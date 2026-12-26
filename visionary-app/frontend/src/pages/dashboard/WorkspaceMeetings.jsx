import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell, CalendarDays, Captions, ChevronDown, ChevronLeft, ChevronRight, Copy, Hand,
  Info, Keyboard, LayoutGrid, Link2, Maximize2, MessageSquare, Mic, MicOff,
  Monitor, MoreVertical, Phone, PhoneOff, Pin, PinOff, Play, Plus, RefreshCw, ScreenShare, Search,
  Send, Settings, Shield, Smile, SwitchCamera, Trash2, UserRound, Users, Video, VideoOff, Volume2, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { computerWorkspace } from '@/lib/workspaceProvider';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { conversationName } from '@/lib/messageFormat';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createMeetingSignalTransport, createMeetingsClient } from '@/services/meetingsClient';
import {
  cacheMeetingNotificationDismissed, cacheMeetingSettings, readMeetingNotificationDismissed, readMeetingSettings,
} from '@/services/continuityCache';
import ProductAction from '@/components/ui/ProductAction';
import ProfileAvatar from '@/components/ProfileAvatar';
import { formatWhen } from '@/components/dashboard/WorkspaceAppsShared';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  MEETING_CAPTIONS_LANGUAGES, MEETING_LAYOUTS, MEETING_LAYOUT_LABEL_KEYS, MEETING_MAX_TILES, MEETING_REACTIONS,
  MEETING_RESOLUTIONS, MEETING_SCREEN_SHARE_TARGETS,
  findMeetingByCode, formatMeetDate, formatMeetDayNumber, formatMeetTime, formatMeetWeekday, formatMeetingTimeZone,
  isMeetingReaction, localDateKey, meetingCapabilities, meetingChatView, meetingDaySections,
  meetingDueNotifications, meetingExitTarget, meetingPollInterval, meetingRetryAt, meetingInviteLink, meetingInviteText, meetingMediaCapabilities, meetingMediaErrorMessage,
  meetingMediaSupported, meetingParticipationAllowed, meetingPresence, meetingSelf, meetingShortcut, meetingSpeechSupported, meetingTileColumns,
  meetingTilePage, meetingTimeZone, normalizeMeetingCode, normalizeMeetingSettings, parseMeetingInvite, parseMeetingSettings,
  resolveMeetingLayout, shiftWeekKey, weekDaysFor,
} from '@/lib/meetingFormat';
import { MeetingMediaSession, createMeetingChime, createMeetingClientId, releaseMeetingStream } from '@/lib/meetingMedia';
import '@/styles/workspace-apps.css';
import '@/styles/workspace-meetings.css';
import '@/styles/meetings-google-material3.css';

const MAX_REACTIONS = 16;

function meetingStatus(meeting, t) {
  if (meeting.status === 'active') return t('Active');
  if (meeting.status === 'ended') return t('Ended');
  return meeting.scheduledAt ? t('Scheduled') : t('Not started');
}

function personLabel(person, accountId, t) {
  if (!person) return t('Participant');
  if (person.uid === accountId) return t('You');
  return person.email || t('Participant');
}

function PersonAvatar({ person, accountId, locale, size = 'small' }) {
  const initial = person && person.uid !== accountId && person.email ? person.email.slice(0, 1).toLocaleUpperCase(locale) : '';
  return <span className={`meet-person-avatar meet-person-avatar-${size}`} aria-hidden="true">
    {initial || <UserRound size={size === 'large' ? 40 : 16} />}
  </span>;
}

function NewMeetingGlyph() {
  return <span className="meet-new-icon" aria-hidden="true">
    <Video size={18} strokeWidth={2} />
    <Plus className="meet-new-plus" size={10} strokeWidth={2.6} />
  </span>;
}

function MeetEmptyIllustration() {
  return <svg className="meet-empty-art" viewBox="0 0 260 160" aria-hidden="true" focusable="false">
    <path d="M62 102c-14-19-8-47 16-55 18-6 33 5 37 17 4-30 37-48 62-29 10 8 15 19 17 31 9-6 24-3 28 10 6 18-3 36-20 42H74c-4 0-8-6-12-16Z" fill="#f8d6e8" />
    <path d="M64 109c14 3 32 2 45 0" stroke="#3c4043" strokeWidth="2" fill="none" strokeLinecap="round" />
    <path d="M96 79h28v22c0 8-6 14-14 14s-14-6-14-14V79Z" fill="#fbbc04" />
    <path d="M124 84h7a7 7 0 0 1 0 14h-7" fill="none" stroke="#3c4043" strokeWidth="2" />
    <path d="M84 104h52" stroke="#3c4043" strokeWidth="2" strokeLinecap="round" />
    <path d="M104 77c3-8 0-13 2-20m8 20c5-9 2-16 8-23" stroke="#3c4043" strokeWidth="1.5" fill="none" strokeLinecap="round" opacity=".55" />
    <rect x="146" y="66" width="62" height="42" rx="4" fill="#fff" stroke="#3c4043" strokeWidth="2" />
    <path d="M146 78h62" stroke="#3c4043" strokeWidth="2" />
    <path d="m164 96 8-9 7 6 6-7 8 10" fill="none" stroke="#3c4043" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M142 56 171 100" stroke="#3c4043" strokeWidth="2" strokeLinecap="round" />
    <path d="m140 60-3-7 2-2 6 4" fill="#fbbc04" stroke="#3c4043" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="m169 98 4 7-7-2" fill="#fff" stroke="#3c4043" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="188" cy="34" r="8" fill="#fbbc04" />
    <path d="M116 33c9-10 20-7 24 2" fill="none" stroke="#3c4043" strokeWidth="1.5" strokeLinecap="round" />
  </svg>;
}

function NewMenu({ t, busy, onCreateForLater, onStartInstant, onScheduleCalendar }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" className="meet-new-pill" aria-label={t('New meeting')} disabled={busy}>
        <NewMeetingGlyph />
        <span>{t('New')}</span>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" sideOffset={8} collisionPadding={12} className="meet-menu meet-new-menu">
      <DropdownMenuItem className="meet-menu-item" disabled={busy} onSelect={onCreateForLater}>
        <Link2 size={17} aria-hidden="true" />
        <span>{t('Create a meeting for later')}</span>
      </DropdownMenuItem>
      <DropdownMenuItem className="meet-menu-item" disabled={busy} onSelect={onStartInstant}>
        <Video size={17} aria-hidden="true" />
        <span>{t('Start an instant meeting')}</span>
      </DropdownMenuItem>
      <DropdownMenuItem className="meet-menu-item" disabled={busy} onSelect={onScheduleCalendar}>
        <CalendarDays size={17} aria-hidden="true" />
        <span>{t('Schedule in Calendar')}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

function MeetTopbar({
  t, joinCode, onJoinCodeChange, onSubmitJoin, joinBusy, joinByCodeBusy, newBusy,
  onCreateForLater, onStartInstant, onScheduleCalendar, onOpenSettings,
}) {
  const joinDisabled = !joinCode.trim() || joinBusy || joinByCodeBusy;
  return <header className="meet-topbar">
    <div className="meet-topbar-center">
      <form className="meet-join" onSubmit={onSubmitJoin} role="search">
        <Keyboard size={20} strokeWidth={1.8} aria-hidden="true" />
        <input type="text" value={joinCode} onChange={event => onJoinCodeChange(event.target.value)}
          placeholder={t('Code or link')} aria-label={t('Meeting code or link')}
          autoComplete="off" spellCheck="false" />
        <button type="submit" className="meet-join-btn" disabled={joinDisabled}>{t('Join')}</button>
      </form>
      <NewMenu t={t} busy={newBusy} onCreateForLater={onCreateForLater} onStartInstant={onStartInstant} onScheduleCalendar={onScheduleCalendar} />
    </div>
    <div className="meet-topbar-right">
      <button type="button" className="meet-topbar-icon" onClick={() => onOpenSettings('home')} aria-label={t('Settings')} title={t('Settings')}>
        <Settings size={20} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  </header>;
}

function MeetRail({ t, active, showMeetings, showCalls }) {
  return <nav className="meet-rail" aria-label={t('Meetings')}>
    <button type="button" className="meet-rail-item" aria-current={active === 'meetings' ? 'page' : undefined} onClick={showMeetings}>
      <span className="meet-rail-icon" aria-hidden="true"><CalendarDays size={21} strokeWidth={1.8} /></span>
      <span>{t('Meetings')}</span>
    </button>
    <button type="button" className="meet-rail-item" aria-current={active === 'calls' ? 'page' : undefined} onClick={showCalls}>
      <span className="meet-rail-icon" aria-hidden="true"><Phone size={21} strokeWidth={1.8} /></span>
      <span>{t('Calls')}</span>
    </button>
  </nav>;
}

function ScheduleHeader({ t, locale, selectedDay, todayKey, onSelectDay, onShiftWeek, calendarOpen, onToggleCalendar, onCloseCalendar, datePopoverRef }) {
  const weekDays = weekDaysFor(selectedDay);
  const weekRef = useRef(null);
  useEffect(() => {
    const wrap = weekRef.current;
    const active = wrap?.querySelector('[aria-current="date"]');
    if (!active) return;
    const centerDay = () => {
      if (wrap.scrollWidth <= wrap.clientWidth) return;
      const day = active.getBoundingClientRect();
      const week = wrap.getBoundingClientRect();
      wrap.scrollLeft += day.left - week.left - (week.width - day.width) / 2;
    };
    centerDay();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(centerDay);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [selectedDay]);
  return <div className="meet-schedule-head">
    <div className="meet-date-wrap" ref={datePopoverRef}>
      <h1 className="meet-date-title"><span className="sr-only">{t('Meetings')} </span>{formatMeetDate(selectedDay, locale)}</h1>
      <button type="button" className="meet-date-btn" onClick={onToggleCalendar} aria-label={t('Open calendar')} aria-expanded={calendarOpen} title={t('Open calendar')}>
        <CalendarDays size={18} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {selectedDay !== todayKey && <button type="button" className="meet-today-btn" onClick={() => onSelectDay(todayKey)}>{t('Today')}</button>}
      {calendarOpen && <div className="meet-date-popover" role="dialog" aria-label={t('Open calendar')}>
        <label className="meet-date-popover-label" htmlFor="meet-date-picker">{t('Select date')}</label>
        <input id="meet-date-picker" type="date" value={selectedDay} onChange={event => {
          if (event.target.value) { onSelectDay(event.target.value); onCloseCalendar(); }
        }} autoFocus />
        {selectedDay !== todayKey && <button type="button" className="meet-date-popover-today" onClick={() => { onSelectDay(todayKey); onCloseCalendar(); }}>{t('Today')}</button>}
      </div>}
    </div>
    <div className="meet-week" ref={weekRef} role="group" aria-label={t('Week')}>
      <button type="button" className="meet-week-arrow" onClick={() => onShiftWeek(-1)} aria-label={t('Previous week')} title={t('Previous week')}>
        <ChevronLeft size={22} aria-hidden="true" />
      </button>
      {weekDays.map(day => <button key={day} type="button" className="meet-week-day" aria-current={day === selectedDay ? 'date' : undefined}
        aria-label={`${formatMeetWeekday(day, locale)} ${formatMeetDayNumber(day, locale)}`} onClick={() => onSelectDay(day)}>
        <span>{formatMeetWeekday(day, locale)}</span>
        <span>{formatMeetDayNumber(day, locale)}</span>
      </button>)}
      <button type="button" className="meet-week-arrow" onClick={() => onShiftWeek(1)} aria-label={t('Next week')} title={t('Next week')}>
        <ChevronRight size={22} aria-hidden="true" />
      </button>
    </div>
  </div>;
}

function meetingCalendarLink(id, start) {
  if (!id || !start || !Number.isFinite(Date.parse(start))) return '';
  return '/dashboard/calendar?' + new URLSearchParams({ event: id, date: new Date(start).toISOString(), view: 'day' }).toString();
}

function MeetingRow({ meeting, t, locale, onOpen, onCopy, onDelete, canDelete, deleting }) {
  const active = meeting.status === 'active';
  const when = meeting.scheduledAt || (active ? meeting.startedAt : meeting.endedAt);
  const calendarLink = meetingCalendarLink(meeting.eventId || meeting.id, meeting.scheduledAt);
  const showMenu = Boolean(calendarLink || onCopy || (canDelete && meeting.status !== 'active'));
  return <div className="meet-meeting-row-wrap">
    <button type="button" className="meet-meeting-row" data-happening={active || undefined} onClick={() => onOpen(meeting.id)}>
      <span className="meet-meeting-time">{when ? formatMeetTime(when, locale) : meetingStatus(meeting, t)}</span>
      <span className="meet-meeting-copy">
        <strong>{meeting.title}</strong>
        {active && <em className="meet-happening-badge">{t('Happening Now')}</em>}
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
    {showMenu && <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="meet-row-menu-btn" disabled={deleting} aria-label={`${t('More options')}: ${meeting.title}`} title={t('More options')}>
          <MoreVertical size={18} aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="meet-menu">
        {calendarLink && <DropdownMenuItem asChild className="meet-menu-item">
          <Link to={calendarLink}><CalendarDays size={16} aria-hidden="true" /><span>{t('Open in Calendar')}</span></Link>
        </DropdownMenuItem>}
        {onCopy && <DropdownMenuItem className="meet-menu-item" onSelect={() => onCopy(meeting)}>
          <Copy size={16} aria-hidden="true" /><span>{t('Copy joining info')}</span>
        </DropdownMenuItem>}
        {canDelete && meeting.status !== 'active' && <DropdownMenuItem className="meet-menu-item meet-menu-danger" onSelect={() => onDelete(meeting)}>
          <Trash2 size={16} aria-hidden="true" /><span>{meeting.status === 'ended' ? t('Delete meeting') : t('Cancel meeting')}</span>
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>}
  </div>;
}

function NotificationPrompt({ t, onDismiss, onAllow }) {
  return <aside className="meet-notify" role="dialog" aria-labelledby="meet-notify-title" aria-describedby="meet-notify-desc">
    <span className="meet-notify-icon" aria-hidden="true"><Bell size={18} /></span>
    <div className="meet-notify-copy">
      <strong id="meet-notify-title">{t('Meeting reminders')}</strong>
      <p id="meet-notify-desc">{t('Get a notification when a meeting starts, even in another tab.')}</p>
    </div>
    <div className="meet-notify-actions">
      <button type="button" className="meet-notify-later" onClick={onDismiss}>{t('Not now')}</button>
      <button type="button" className="meet-notify-allow" onClick={onAllow}>{t('Allow notifications')}</button>
    </div>
  </aside>;
}

function VideoSurface({ stream, muted = false, mirrored = false, speakerId = '', t, registerVideo, className = '' }) {
  const ref = useRef(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    if (element.srcObject !== stream) element.srcObject = stream || null;
    const play = () => {
      const promise = element.play?.();
      if (promise?.catch) promise.catch(() => setBlocked(true));
    };
    if (element.readyState >= 1) play();
    else element.addEventListener('loadedmetadata', play, { once: true });
    return () => element.removeEventListener('loadedmetadata', play);
  }, [stream]);
  useEffect(() => {
    const element = ref.current;
    if (!element || !speakerId || typeof element.setSinkId !== 'function') return;
    try { void element.setSinkId(speakerId).catch(() => {}); } catch { /* unsupported sink */ }
  }, [speakerId, stream]);
  useEffect(() => {
    const element = ref.current;
    if (!registerVideo) return undefined;
    registerVideo(element);
    return () => registerVideo(null);
  }, [registerVideo]);
  return <div className={`meet-video-surface ${className}`}>
    <video ref={ref} autoPlay playsInline muted={muted} className="meet-video" data-mirrored={mirrored || undefined}
      style={mirrored ? { transform: 'scaleX(-1)' } : undefined} />
    {blocked && <button type="button" className="meet-video-play" onClick={() => { setBlocked(false); ref.current?.play?.().catch(() => setBlocked(true)); }}>
      <Play size={16} aria-hidden="true" />{t('Click to play')}
    </button>}
  </div>;
}

function CallTile({
  t, locale, accountId, person, isSelf, stream, screenStream, cameraOn, micOn, speaking, handRaised,
  pinned, remotePresence, presentSharing, onTogglePin, registerVideo, speakerId, mirrorSelf, showPin,
  connection, tileStyle,
}) {
  const hasLocalVideo = isSelf && cameraOn && Boolean(stream?.getVideoTracks?.().some(track => track.readyState === 'live'));
  const hasRemoteVideo = !isSelf && !remotePresence?.cameraOff && Boolean(stream?.getVideoTracks?.().some(track => track.readyState === 'live'));
  const showingScreen = isSelf ? Boolean(screenStream) : Boolean(presentSharing);
  const videoStream = showingScreen ? (isSelf ? screenStream : stream) : (hasLocalVideo || hasRemoteVideo ? stream : null);
  const muted = Boolean(remotePresence?.muted) || (isSelf && !micOn);
  const label = personLabel(person, accountId, t);
  const initial = person && person.uid !== accountId && person.email ? person.email.slice(0, 1).toLocaleUpperCase(locale) : '';
  const showAvatar = !videoStream;
  return <div className={`meet-call-tile${speaking ? ' is-speaking' : ''}`} style={tileStyle} data-self={isSelf || undefined}
    data-raised={handRaised || undefined} data-pinned={pinned || undefined} data-video={!showAvatar || undefined}
    data-sharing={showingScreen || undefined} data-connection={connection || undefined}>
    {videoStream && <VideoSurface stream={videoStream} muted={isSelf} mirrored={isSelf && !showingScreen && mirrorSelf}
      speakerId={isSelf ? '' : speakerId} t={t} registerVideo={registerVideo} />}
    {showAvatar && <span className="meet-call-avatar" aria-hidden="true">
      {initial || <UserRound size={38} strokeWidth={1.6} />}
    </span>}
    {handRaised && <span className="meet-call-hand meeting-hand-badge" aria-label={t('Hand raised')} title={t('Hand raised')}>
      <Hand size={13} aria-hidden="true" /><span className="sr-only">{t('Hand raised')}</span>
    </span>}
    {showingScreen && <span className="meet-call-presenting">{t('Presenting')}</span>}
    {pinned && <span className="meet-call-pinned"><Pin size={12} aria-hidden="true" />{t('Pinned')}</span>}
    <span className="meet-call-tile-name">
      <span className="meet-call-mic" data-muted={muted || undefined} aria-label={muted ? t('Muted') : undefined}>
        {muted ? <MicOff size={14} aria-hidden="true" /> : <Mic size={14} aria-hidden="true" />}
      </span>
      <span className="meet-call-name-text">{label}{person?.role === 'host' ? ` · ${t('Host')}` : ''}</span>
      {speaking && <span className="meet-speaking-dot" aria-label={t('Speaking')}><span aria-hidden="true" /></span>}
    </span>
    {showPin && <button type="button" className="meet-tile-pin" onClick={() => onTogglePin(person.uid)}
      aria-label={pinned ? t('Unpin from the screen') : t('Pin to the screen')} title={pinned ? t('Unpin from the screen') : t('Pin to the screen')}
      aria-pressed={pinned}>
      {pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
    </button>}
  </div>;
}

function PrejoinLobby({
  t, locale, meeting, user, accountId, mediaCapabilities, settings, onUpdateSettings, devices, refreshDevices,
  onJoin, joinBusy, joinError, onOpenSettings,
}) {
  const mediaAvailable = Boolean(mediaCapabilities?.available);
  const supported = meetingMediaSupported() && typeof globalThis.MediaStream === 'function';
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [videoError, setVideoError] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [streamTick, setStreamTick] = useState(0);
  const [selectedAudio, setSelectedAudio] = useState(settings.microphoneId || '');
  const [selectedVideo, setSelectedVideo] = useState(settings.cameraId || '');
  const [selectedSpeaker, setSelectedSpeaker] = useState(settings.speakerId || '');
  const streamRef = useRef(null);
  const videoRef = useRef(null);
  const previewRequests = useRef({ audio: 0, video: 0 });
  const speakerSupported = typeof globalThis.HTMLMediaElement !== 'undefined' && 'setSinkId' in globalThis.HTMLMediaElement.prototype;
  const displayName = user?.full_name || user?.email || t('You');
  const meta = meeting.scheduledAt ? formatWhen(meeting.scheduledAt, locale) : meetingStatus(meeting, t);
  const otherPresent = (meeting.participants || []).filter(person => person?.state === 'joined' && person.uid !== accountId);
  const needsAdmission = !meeting.host && meeting.waitingRoom;
  const mediaReason = t('This workspace has no calling service. You can still use meeting chat.');

  function stopPreview() {
    previewRequests.current.audio++;
    previewRequests.current.video++;
    releaseMeetingStream(streamRef.current);
    streamRef.current = null;
  }

  async function ensureTrack(kind, { enabled, deviceId } = {}) {
    if (!mediaAvailable || !supported || joinBusy) return false;
    const media = navigator.mediaDevices;
    const request = ++previewRequests.current[kind];
    if (kind === 'video') setRequesting(true);
    const targetDevice = deviceId !== undefined ? deviceId : (kind === 'audio' ? selectedAudio : selectedVideo);
    try {
      const stream = kind === 'audio'
        ? await media.getUserMedia({ audio: meetingAudioConstraintsSafe(settings, targetDevice) })
        : await media.getUserMedia({ video: meetingVideoConstraintsSafe(settings, targetDevice) });
      if (request !== previewRequests.current[kind]) { releaseMeetingStream(stream); return false; }
      const track = kind === 'audio' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      if (!track) { releaseMeetingStream(stream); throw Object.assign(Error('Missing track'), { name: 'NotFoundError' }); }
      if (!streamRef.current) streamRef.current = new MediaStream();
      const old = kind === 'audio' ? streamRef.current.getAudioTracks() : streamRef.current.getVideoTracks();
      for (const existing of old) { existing.stop(); streamRef.current.removeTrack(existing); }
      streamRef.current.addTrack(track);
      const on = enabled !== false;
      track.enabled = on;
      track.addEventListener('ended', () => {
        if (kind === 'audio') { setAudioError('Camera or microphone access was interrupted.'); setMicOn(false); }
        else { setVideoError('Camera or microphone access was interrupted.'); setCameraOn(false); }
        setStreamTick(value => value + 1);
      });
      if (kind === 'audio') { setAudioError(''); setMicOn(on); }
      else { setVideoError(''); setCameraOn(on); }
      setStreamTick(value => value + 1);
      void refreshDevices?.();
      return true;
    } catch (error) {
      if (request !== previewRequests.current[kind]) return false;
      const message = meetingMediaErrorMessage(error);
      if (kind === 'audio') { setAudioError(message); setMicOn(false); }
      else { setVideoError(message); setCameraOn(false); }
      void refreshDevices?.();
      return false;
    } finally {
      if (kind === 'video' && request === previewRequests.current.video) setRequesting(false);
    }
  }

  // A stored device selection is not consent to capture in this meeting.
  useEffect(() => () => stopPreview(), []);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    if (element.srcObject !== streamRef.current) element.srcObject = streamRef.current;
    const promise = element.play?.();
    if (promise?.catch) promise.catch(() => {});
  }, [streamTick, cameraOn, mediaAvailable]);

  useEffect(() => {
    if (!mediaAvailable) return undefined;
    const media = navigator.mediaDevices;
    if (!media?.addEventListener) return undefined;
    const onChange = () => { void refreshDevices?.(); };
    media.addEventListener('devicechange', onChange);
    return () => media.removeEventListener('devicechange', onChange);
  }, [mediaAvailable, refreshDevices]);

  useEffect(() => {
    setSelectedAudio(settings.microphoneId || '');
    setSelectedVideo(settings.cameraId || '');
    setSelectedSpeaker(settings.speakerId || '');
  }, [settings.microphoneId, settings.cameraId, settings.speakerId]);

  async function toggleMic() {
    if (!mediaAvailable || !supported) return;
    const track = streamRef.current?.getAudioTracks?.()[0];
    if (track) {
      const next = !micOn;
      track.enabled = next;
      setMicOn(next);
      return;
    }
    if (micOn) { setMicOn(false); return; }
    await ensureTrack('audio', { enabled: true });
  }

  async function toggleCamera() {
    if (!mediaAvailable || !supported) return;
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (track) {
      const next = !cameraOn;
      track.enabled = next;
      setCameraOn(next);
      return;
    }
    if (cameraOn) { setCameraOn(false); return; }
    await ensureTrack('video', { enabled: true });
  }

  async function changeAudioDevice(value) {
    setSelectedAudio(value);
    onUpdateSettings({ microphoneId: value });
    if (streamRef.current?.getAudioTracks?.().length || micOn) await ensureTrack('audio', { enabled: micOn, deviceId: value });
  }

  async function changeVideoDevice(value) {
    setSelectedVideo(value);
    onUpdateSettings({ cameraId: value });
    if (streamRef.current?.getVideoTracks?.().length || cameraOn) await ensureTrack('video', { enabled: cameraOn, deviceId: value });
  }

  function changeSpeaker(value) {
    setSelectedSpeaker(value);
    onUpdateSettings({ speakerId: value });
  }

  function finishJoin({ present = false } = {}) {
    if (joinBusy) return;
    stopPreview();
    setMicOn(false); setCameraOn(false); setRequesting(false);
    onJoin({ micOn, cameraOn, present });
  }

  const errorText = audioError || videoError;
  const hasPreviewVideo = Boolean(cameraOn && streamRef.current?.getVideoTracks?.().some(track => track.readyState === 'live'));

  return <div className="meet-prejoin">
    <div className="meet-prejoin-main">
      <section className="meet-prejoin-preview" aria-label={t('Camera preview')}>
        <div className="meet-prejoin-tile" data-camera-off={!hasPreviewVideo || undefined}>
          {mediaAvailable && supported && hasPreviewVideo
            ? <video ref={videoRef} autoPlay playsInline muted className="meet-prejoin-video"
              data-mirrored={settings.mirrorSelf || undefined} style={settings.mirrorSelf ? { transform: 'scaleX(-1)' } : undefined} />
            : <ProfileAvatar name={displayName} photo={user?.photo_url} size={112} />}
          <span className="meet-prejoin-name">{displayName}</span>
          {mediaAvailable && (!hasPreviewVideo || !micOn) && <span className="meet-prejoin-off-label">{!hasPreviewVideo ? t('Camera is off') : t('Microphone is off')}</span>}
          <div className="meet-prejoin-controls" aria-label={t('Meeting controls')}>
            <button type="button" className={`meet-prejoin-control${micOn ? '' : ' is-off'}`}
              disabled={!mediaAvailable || !supported}
              onClick={() => void toggleMic()} aria-label={micOn ? t('Mute microphone') : t('Unmute microphone')}
              aria-pressed={!micOn} aria-description={!mediaAvailable ? mediaReason : undefined}
              title={!mediaAvailable ? `${t('Microphone')} — ${mediaReason}` : micOn ? t('Mute microphone') : t('Unmute microphone')}>
              {micOn ? <Mic size={20} aria-hidden="true" /> : <MicOff size={20} aria-hidden="true" />}
            </button>
            <button type="button" className={`meet-prejoin-control${cameraOn ? '' : ' is-off'}`}
              disabled={!mediaAvailable || !supported}
              onClick={() => void toggleCamera()} aria-label={cameraOn ? t('Turn off camera') : t('Turn on camera')}
              aria-pressed={!cameraOn} aria-description={!mediaAvailable ? mediaReason : undefined}
              title={!mediaAvailable ? `${t('Camera')} — ${mediaReason}` : cameraOn ? t('Turn off camera') : t('Turn on camera')}>
              {cameraOn ? <Video size={20} aria-hidden="true" /> : <VideoOff size={20} aria-hidden="true" />}
            </button>
            <button type="button" className="meet-prejoin-control meet-prejoin-settings" onClick={() => onOpenSettings('call', 'audio')}
              aria-label={t('Settings')} title={t('Settings')}>
              <Settings size={19} aria-hidden="true" />
            </button>
          </div>
        </div>
        {mediaAvailable && <div className="meet-prejoin-devices" aria-label={t('Meeting controls')}>
          <label className="meet-device-chip">
            <Mic size={15} aria-hidden="true" />
            <select aria-label={t('Microphone')} value={selectedAudio} onChange={event => void changeAudioDevice(event.target.value)}>
              <option value="">{t('Default')}</option>
              {(devices?.audioInputs || []).map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t('Microphone')} ${index + 1}`}</option>)}
            </select>
          </label>
          <label className="meet-device-chip">
            <Volume2 size={15} aria-hidden="true" />
            <select aria-label={t('Speaker')} value={selectedSpeaker} disabled={!speakerSupported}
              title={!speakerSupported ? t('Speaker selection isn\'t supported in this browser.') : undefined}
              onChange={event => changeSpeaker(event.target.value)}>
              {!speakerSupported && <option value="">{t('Unavailable')}</option>}
              {speakerSupported && <option value="">{t('Default')}</option>}
              {speakerSupported && (devices?.audioOutputs || []).map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t('Speaker')} ${index + 1}`}</option>)}
            </select>
          </label>
          <label className="meet-device-chip">
            <Video size={15} aria-hidden="true" />
            <select aria-label={t('Camera')} value={selectedVideo} onChange={event => void changeVideoDevice(event.target.value)}>
              <option value="">{t('Default')}</option>
              {(devices?.videoInputs || []).map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t('Camera')} ${index + 1}`}</option>)}
            </select>
          </label>
        </div>}
        {requesting && <p className="meet-prejoin-note" role="status">{t('Starting your camera…')}</p>}
        {mediaAvailable && supported && errorText && <p className="meet-prejoin-error" role="alert">
          <span>{t(errorText)}</span>
          <button type="button" className="meet-inline-action" onClick={() => void ensureTrack(audioError ? 'audio' : 'video', { enabled: true })}>
            <RefreshCw size={14} aria-hidden="true" />{t('Try again')}
          </button>
        </p>}
        {mediaAvailable && !supported && <p className="meet-prejoin-note" role="note">
          {t('Camera and microphone aren\'t supported in this browser.')}
        </p>}
        {mediaAvailable && !mediaCapabilities.turn && <p className="meet-prejoin-note" role="note">
          {t('Calls use direct peer-to-peer connections without a TURN relay.')}
        </p>}
        {!mediaAvailable && <p className="meet-prejoin-honest" role="note">
          <Info size={16} aria-hidden="true" />
          <span><strong>{t('Audio and video are unavailable')}.</strong> {mediaCapabilities?.reason || t('This workspace has no calling service. You can still use meeting chat.')}</span>
        </p>}
      </section>
      <aside className="meet-prejoin-side">
        <h1>{t('Ready to join?')}</h1>
        <p className="meet-prejoin-presence">
          {otherPresent.length === 0 ? t('No one else is here')
            : otherPresent.length === 1 ? t('{name} is in this call', { name: personLabel(otherPresent[0], accountId, t) })
              : t('{count} people are in this call', { count: otherPresent.length })}
        </p>
        <h2 className="meet-prejoin-title">{meeting.title}</h2>
        <p className="meet-prejoin-meta">{meta}{meeting.joinCode ? ` · ${t('Code')}: ${meeting.joinCode}` : ''}</p>
        <ProductAction variant="primary" className="meet-join-now" busy={joinBusy} onClick={() => finishJoin()}>
          {needsAdmission ? t('Ask to join') : t('Join now')}
        </ProductAction>
        {mediaAvailable && supported && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="meet-prejoin-more" aria-label={t('Other ways to join')}>
              {t('Other ways to join')} <ChevronDown size={15} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" sideOffset={6} className="meet-menu">
            <DropdownMenuItem className="meet-menu-item" onSelect={() => finishJoin({ present: true })}>
              <ScreenShare size={16} aria-hidden="true" /><span>{t('Present')}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
        {joinError && <p className="files-dialog-error meet-inline-error" role="alert">{joinError}</p>}
      </aside>
    </div>
  </div>;
}

// Thin wrappers keep constraint builders localized with the settings helpers.
function meetingAudioConstraintsSafe(settings, deviceId) {
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const id = deviceId !== undefined ? deviceId : settings?.microphoneId;
  if (id) audio.deviceId = { ideal: id };
  return audio;
}
function meetingVideoConstraintsSafe(settings, deviceId) {
  const resolution = MEETING_RESOLUTIONS.find(item => item.value === settings?.sendResolution) || MEETING_RESOLUTIONS[0];
  const video = { width: { ideal: resolution.width }, height: { ideal: resolution.height }, frameRate: { ideal: 24, max: 30 } };
  const id = deviceId !== undefined ? deviceId : settings?.cameraId;
  if (id) video.deviceId = { ideal: id };
  return video;
}

function WaitingScreen({ t, user, onLeave, leaveBusy }) {
  const displayName = user?.full_name || user?.email || t('You');
  return <div className="meet-prejoin">
    <div className="meet-center-screen" role="status">
      <ProfileAvatar name={displayName} photo={user?.photo_url} size={92} />
      <h1>{t('Waiting for the host to admit you')}</h1>
      <p>{t('Keep this page open. The room updates automatically.')}</p>
      <ProductAction variant="secondary" busy={leaveBusy} onClick={onLeave}>{t('Leave waiting room')}</ProductAction>
    </div>
  </div>;
}

function BlockedAccessScreen({ t, title, message, actionLabel, onAction, busy }) {
  return <div className="meet-prejoin">
    <div className="meet-center-screen" role="status">
      <span className="meet-ended-icon" aria-hidden="true"><Shield size={28} /></span>
      <h1>{title}</h1>
      <p>{message}</p>
      <ProductAction variant="primary" busy={busy} onClick={onAction}>{actionLabel}</ProductAction>
      <Link to="/dashboard/meetings" className="meet-link-action">{t('Back to home')}</Link>
    </div>
  </div>;
}

function EndedScreen({ t, onHome }) {
  return <div className="meet-prejoin">
    <div className="meet-center-screen">
      <span className="meet-ended-icon" aria-hidden="true"><PhoneOff size={28} /></span>
      <h1>{t('This meeting has ended')}</h1>
      <p>{t('Meeting attendance is closed.')}</p>
      <ProductAction variant="secondary" onClick={onHome}>{t('Back to home')}</ProductAction>
    </div>
  </div>;
}

function CallStage({
  t, locale, accountId, present, mediaAvailable, mediaSnapshot, settings, pinnedUid,
  onTogglePin, speakingUids, remoteByUid, reactionFeed, captionLines, page, onPage, registerVideo,
  selfMinimized, onToggleSelfMinimized, panelOpen = false,
}) {
  const media = mediaSnapshot;
  const [stageAspect, setStageAspect] = useState(() => {
    if (typeof window === 'undefined') return 16 / 9;
    const panelWidth = panelOpen ? 360 : 0;
    const barHeight = window.innerWidth <= 640 ? 112 : 80;
    return (window.innerWidth - panelWidth) / Math.max(1, window.innerHeight - barHeight);
  });
  useEffect(() => {
    function updateStageAspect() {
      const panelWidth = panelOpen ? 360 : 0;
      const barHeight = window.innerWidth <= 640 ? 112 : 80;
      setStageAspect((window.innerWidth - panelWidth) / Math.max(1, window.innerHeight - barHeight));
    }
    window.addEventListener('resize', updateStageAspect);
    return () => window.removeEventListener('resize', updateStageAspect);
  }, [panelOpen]);
  const selfPerson = present.find(person => person.uid === accountId) || null;
  const hasVideo = person => {
    if (!mediaAvailable) return false;
    if (person.uid === accountId) return Boolean(media?.cameraOn || media?.sharing);
    const remote = remoteByUid.get(person.uid);
    if (!remote) return false;
    if (remote.presence?.cameraOff) return false;
    return Boolean(remote.stream?.getVideoTracks?.().some(track => track.readyState === 'live'));
  };
  const baseList = settings.hideTilesWithoutVideo && mediaAvailable
    ? present.filter(person => hasVideo(person) || person.uid === pinnedUid)
    : present;
  const visible = baseList;
  const anySharing = Boolean(media?.sharing) || [...remoteByUid.values()].some(entry => entry.presence?.sharing);
  const speakingUid = speakingUids.find(uid => visible.some(person => person.uid === uid))
    || visible.find(person => speakingUids.includes(person.uid))?.uid || '';
  const sharingUid = media?.sharing ? accountId
    : [...remoteByUid.entries()].find(([, entry]) => entry.presence?.sharing)?.[0] || '';
  const layout = resolveMeetingLayout(settings.layoutMode, { pinned: Boolean(pinnedUid), sharing: anySharing, count: visible.length });
  const mainUid = (pinnedUid && visible.some(person => person.uid === pinnedUid) ? pinnedUid : '')
    || (sharingUid && visible.some(person => person.uid === sharingUid) ? sharingUid : '')
    || (speakingUid && visible.some(person => person.uid === speakingUid) ? speakingUid : '')
    || (visible[0]?.uid || '');
  const paging = meetingTilePage(visible, page, settings.maxTiles);
  const selfHiddenBySetting = Boolean(selfMinimized && selfPerson && mediaAvailable && !media?.sharing);
  const gridPeople = (layout === 'grid' ? paging.items : visible)
    .filter(person => !(selfHiddenBySetting && person.uid === accountId));
  const gridColumns = layout === 'grid' ? meetingTileColumns(gridPeople.length, stageAspect) : 1;
  const gridRows = layout === 'grid' ? Math.max(1, Math.ceil(gridPeople.length / gridColumns)) : 1;
  const mainPerson = visible.find(person => person.uid === mainUid) || null;
  const stripPeople = layout === 'grid' ? [] : visible.filter(person => person.uid !== mainUid);
  const primaryMuted = !media?.micOn && mediaAvailable;

  function renderTile(person, tileStyle) {
    const isSelf = person.uid === accountId;
    const remote = isSelf ? null : remoteByUid.get(person.uid);
    const localSpeaking = Boolean(media?.selfSpeaking && isSelf);
    const remoteSpeaking = Boolean(remote?.presence?.speaking || speakingUids.includes(person.uid));
    const speaking = isSelf ? localSpeaking : remoteSpeaking;
    return <CallTile
      key={person.uid}
      t={t}
      locale={locale}
      accountId={accountId}
      person={person}
      isSelf={isSelf}
      stream={isSelf ? media?.localStream : remote?.stream || null}
      screenStream={isSelf ? media?.screenStream : null}
      cameraOn={isSelf ? Boolean(media?.cameraOn) : true}
      micOn={isSelf ? Boolean(media?.micOn) : true}
      speaking={speaking}
      handRaised={Boolean(person.handRaised)}
      pinned={pinnedUid === person.uid}
      remotePresence={remote?.presence || null}
      presentSharing={!isSelf && Boolean(remote?.presence?.sharing)}
      onTogglePin={onTogglePin}
      registerVideo={element => registerVideo(person.uid, element)}
      speakerId={isSelf ? '' : settings.speakerId}
      mirrorSelf={settings.mirrorSelf}
      showPin={visible.length > 1}
      connection={remote?.connection || ''}
      tileStyle={tileStyle}
    />;
  }

  const isEmpty = gridPeople.length === 0;

  return <div className="meet-stage-wrap">
    {mediaAvailable && media?.status === 'requesting' && <p className="meet-stage-status" role="status">{t('Starting your camera…')}</p>}
    {mediaAvailable && media?.status === 'blocked' && !media?.micOn && !media?.cameraOn && <p className="meet-stage-banner" role="status">
      <Info size={15} aria-hidden="true" />
      <span>{t((media.audioError || media.videoError) || 'Camera or microphone could not be started.')} {t('You can still see and hear the meeting.')}</span>
    </p>}
    {isEmpty ? <p className="meet-stage-empty">{t('No one has their camera on.')}</p>
      : layout === 'grid'
        ? <div className="meet-call-tiles" data-layout={settings.layoutMode} data-count={gridPeople.length}
          style={{ '--meet-tile-cols': gridColumns, '--meet-tile-rows': gridRows }}>
          {gridPeople.map((person, index) => {
            const row = Math.floor(index / gridColumns);
            const rowItems = Math.min(gridColumns, gridPeople.length - row * gridColumns);
            const column = Math.floor((gridColumns - rowItems) / 2) + (index % gridColumns) + 1;
            return renderTile(person, { gridColumn: column, gridRow: row + 1 });
          })}
        </div>
        : <div className={`meet-call-layout meet-call-layout-${layout}`}>
          <div className="meet-call-main-tile">{mainPerson ? (selfHiddenBySetting && mainPerson.uid === accountId ? null : renderTile(mainPerson)) : null}</div>
          {stripPeople.length > 0 && <div className="meet-call-strip" data-layout={layout}>
            {stripPeople.slice(0, layout === 'sidebar' ? 8 : 6).map(person => renderTile(person))}
            {stripPeople.length > (layout === 'sidebar' ? 8 : 6) && <span className="meet-strip-more">+{stripPeople.length - (layout === 'sidebar' ? 8 : 6)}</span>}
          </div>}
        </div>}
    {layout === 'grid' && paging.pages > 1 && <div className="meet-stage-pager">
      <button type="button" className="meet-call-control" disabled={paging.page === 0} onClick={() => onPage(paging.page - 1)} aria-label={t('Previous page')}><ChevronLeft size={18} aria-hidden="true" /></button>
      <span>{t('Page {page} of {pages}', { page: paging.page + 1, pages: paging.pages })}</span>
      <button type="button" className="meet-call-control" disabled={paging.page >= paging.pages - 1} onClick={() => onPage(paging.page + 1)} aria-label={t('Next page')}><ChevronRight size={18} aria-hidden="true" /></button>
    </div>}
    {selfHiddenBySetting && selfPerson && mediaAvailable && <div className="meet-mini-self" data-speaking={media?.selfSpeaking || undefined}>
      <div className="meet-mini-self-video">
        {media?.screenStream
          ? <VideoSurface stream={media.screenStream} muted t={t} />
          : media?.cameraOn && media?.localStream?.getVideoTracks?.().some(track => track.readyState === 'live')
            ? <VideoSurface stream={media.localStream} muted mirrored={settings.mirrorSelf} t={t} />
            : <span className="meet-call-avatar meet-mini-avatar" aria-hidden="true"><UserRound size={20} /></span>}
        <span className="meet-mini-name"><MicOff size={12} aria-hidden="true" />{personLabel(selfPerson, accountId, t)}</span>
      </div>
      <button type="button" className="meet-mini-expand" onClick={onToggleSelfMinimized} aria-label={t('Expand your video')} title={t('Expand your video')}>
        <Maximize2 size={15} aria-hidden="true" />
      </button>
    </div>}
    <div className="meet-reactions-layer" aria-hidden="true">
      {reactionFeed.map((reaction, index) => <span key={reaction.id} className="meet-reaction-bubble"
        data-animate={settings.reactionAnimations || undefined} style={{ '--meet-reaction-index': index }}>
        <span className="meet-reaction-emoji">{reaction.emoji}</span>
        <span className="meet-reaction-name">{reaction.label}</span>
      </span>)}
    </div>
    {mediaAvailable && media?.captionsOn && <div className="meet-captions" data-captions-live="true" aria-live="polite">
      {captionLines.length === 0 ? <p className="meet-caption-line is-listening">{t('Listening…')}</p>
        : captionLines.map(line => <p key={line.id} className="meet-caption-line" data-final={line.final || undefined}>
          <strong>{line.speaker}:</strong> <span>{line.text}</span>
        </p>)}
    </div>}
    {mediaAvailable && media?.captionError && <p className="meet-captions-error" role="alert">{t(media.captionError)}</p>}
    {primaryMuted && mediaAvailable && <span className="sr-only" role="status">{t('Microphone is off')}</span>}
  </div>;
}

function MeetingChatList({ messages, accountId, locale, t }) {
  if (!messages.length) return null;
  return messages.map(message => <article key={message.id} className="meet-chat-item" data-mine={message.authorUid === accountId || undefined}>
    <header><strong>{message.authorUid === accountId ? t('You') : message.email || t('Participant')}</strong><time dateTime={message.createdAt}>{formatWhen(message.createdAt, locale)}</time></header>
    <p>{message.body}</p>
  </article>);
}

function MeetingDetailsPanel({ t, meeting, joiningInfo, onCopyJoiningInfo, onClose, capabilities, mediaAvailable }) {
  return <aside className="meet-call-panel meet-details-panel" aria-label={t('Meeting details')}>
    <header className="meet-panel-head">
      <h2>{t('Meeting details')}</h2>
      <button type="button" className="meet-panel-close" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={20} aria-hidden="true" /></button>
    </header>
    <div className="meet-panel-body">
      <h3 className="meet-details-title">{meeting.title}</h3>
      <p className="meet-details-joining">{joiningInfo}</p>
      <ProductAction variant="primary" className="meet-copy-joining" onClick={onCopyJoiningInfo}>
        <Copy size={16} aria-hidden="true" />{t('Copy joining info')}
      </ProductAction>
      {mediaAvailable && <p className="meet-panel-note">{t('Audio and video use a direct peer-to-peer connection without a TURN relay.')}</p>}
      {!mediaAvailable && <p className="meet-panel-note">{meeting.media?.reason || t('This workspace has no calling service. You can still use meeting chat.')}</p>}
      {!capabilities.chat && <p className="meet-panel-note">{t('Meeting chat is not available on this server.')}</p>}
    </div>
  </aside>;
}

function PeoplePanel({
  t, locale, accountId, selfName, host, present, waiting, raisedHands, admitBusy, denyBusy, removeBusy, muteBusy, lowerBusy,
  onAdmit, onAdmitAll, onDeny, onRemove, onMute, onLowerHand, onAddPeople, onTogglePin, pinnedUid, onClose,
  capabilities, presenceByUid, selfMicOn, onSearchChange, search,
}) {
  const addPeopleReason = t('Adding people isn\'t available on this server.');
  const query = search.trim().toLowerCase();
  const matches = person => !query || `${person.email || ''} ${person.uid}`.toLowerCase().includes(query);
  const filteredPresent = present.filter(matches);
  const filteredWaiting = waiting.filter(matches);
  const filteredHands = raisedHands.filter(matches);
  return <aside className="meet-call-panel meet-people-panel" aria-label={t('People')}>
    <header className="meet-panel-head">
      <h2>{t('People')}</h2>
      <button type="button" className="meet-panel-close" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={20} aria-hidden="true" /></button>
    </header>
    <div className="meet-panel-body">
      <button type="button" className="meet-panel-primary-action" onClick={onAddPeople}>
        <Plus size={16} aria-hidden="true" />{t('Add people')}
      </button>
      <label className="meet-people-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" value={search} onChange={event => onSearchChange(event.target.value)}
          placeholder={t('Search for people')} aria-label={t('Search for people')} />
      </label>
      <section className="meet-people-section" aria-labelledby="meet-people-in">
        <h3 id="meet-people-in">{t('In the meeting')} <span className="meet-panel-count">{present.length}</span></h3>
        {filteredPresent.length ? <ul className="meet-people-list" aria-label={t('Contributors')}>
          {filteredPresent.map(person => {
            const isSelf = person.uid === accountId;
            const presence = presenceByUid.get(person.uid);
            const muted = isSelf ? !selfMicOn : Boolean(presence?.muted);
            const actions = [];
            if (isSelf && person.handRaised) actions.push({ key: 'lower-self', label: t('Lower hand'), onSelect: () => onLowerHand(person.uid), busy: lowerBusy === person.uid });
            if (!isSelf) actions.push({ key: 'pin', label: pinnedUid === person.uid ? t('Unpin from the screen') : t('Pin to the screen'), onSelect: () => onTogglePin(person.uid) });
            if (!isSelf && host && capabilities.hostMute) actions.push({ key: 'mute', label: t('Mute'), onSelect: () => onMute(person.uid), busy: muteBusy === person.uid });
            if (!isSelf && host && capabilities.hostLowerHand && person.handRaised) actions.push({ key: 'lower', label: t('Lower hand'), onSelect: () => onLowerHand(person.uid), busy: lowerBusy === person.uid });
            if (!isSelf && host && capabilities.removeParticipant) actions.push({ key: 'remove', label: t('Remove from the call'), onSelect: () => onRemove(person.uid), busy: removeBusy === person.uid, danger: true });
            return <li key={person.uid} className="meet-person-row" data-person-uid={person.uid}>
              <PersonAvatar person={person} accountId={accountId} locale={locale} />
              <span className="meet-person-copy">
                <span className="meet-person-name">{isSelf ? `${selfName} (${t('You')})` : personLabel(person, accountId, t)}</span>
                {person.role === 'host' && <span className="meet-person-role">{t('Meeting host')}</span>}
              </span>
              {person.handRaised && <span className="meet-person-meta meeting-hand-badge"><Hand size={12} aria-hidden="true" /></span>}
              {muted && <span className="meet-person-meta" aria-label={t('Muted')} title={t('Muted')}><MicOff size={15} aria-hidden="true" /></span>}
              {actions.length > 0 && <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="meet-person-menu-btn" aria-label={`${t('More options')}: ${personLabel(person, accountId, t)}`} title={t('More options')}>
                    <MoreVertical size={16} aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={6} className="meet-menu meet-menu-dark">
                  {actions.map(action => <DropdownMenuItem key={action.key} className={`meet-menu-item${action.danger ? ' meet-menu-danger' : ''}`}
                    disabled={Boolean(action.busy)} onSelect={action.onSelect}>
                    <span>{action.label}</span>
                  </DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>}
            </li>;
          })}
        </ul> : <p className="meet-panel-empty">{query ? t('No matching people') : t('No one is in the room yet.')}</p>}
      </section>
      {host && <section className="meet-people-section" aria-labelledby="meet-people-waiting">
        <h3 id="meet-people-waiting">{t('In the waiting room')} <span className="meet-panel-count">{waiting.length}</span></h3>
        {filteredWaiting.length ? <>
          {filteredWaiting.length > 1 && <button type="button" className="meet-panel-action" disabled={Boolean(admitBusy)} onClick={onAdmitAll}>{t('Bring everyone in')}</button>}
          <ul className="meet-people-list">
            {filteredWaiting.map(person => <li key={person.uid} className="meet-person-row">
              <PersonAvatar person={person} accountId={accountId} locale={locale} />
              <span className="meet-person-name">{person.email || t('Participant')}</span>
              <span className="meet-waiting-actions">
                {capabilities.denyParticipant && <button type="button" className="meet-panel-action meet-panel-action-danger" disabled={Boolean(denyBusy || admitBusy)} onClick={() => onDeny(person.uid)}>{t('Deny')}</button>}
                <button type="button" className="meet-panel-action" disabled={Boolean(admitBusy)} onClick={() => onAdmit(person.uid)}>{t('Bring in')}</button>
              </span>
            </li>)}
          </ul>
        </> : <p className="meet-panel-empty">{t('No one is in the waiting room yet.')}</p>}
      </section>}
      {raisedHands.length > 0 && <section className="meet-people-section" aria-labelledby="meet-people-hands">
        <h3 id="meet-people-hands">{t('Raised hands')} <span className="meet-panel-count">{raisedHands.length}</span></h3>
        <ul className="meet-people-list">
          {filteredHands.map(person => <li key={person.uid} className="meet-person-row">
            <PersonAvatar person={person} accountId={accountId} locale={locale} />
            <span className="meet-person-name">{personLabel(person, accountId, t)}</span>
            <span className="meet-person-meta meeting-hand-badge"><Hand size={12} aria-hidden="true" />{t('Hand raised')}</span>
            {host && capabilities.hostLowerHand && person.uid !== accountId && <button type="button" className="meet-panel-action" disabled={lowerBusy === person.uid} onClick={() => onLowerHand(person.uid)}>{t('Lower hand')}</button>}
          </li>)}
        </ul>
      </section>}
      {!capabilities.addParticipants && <p className="meet-panel-empty">{addPeopleReason}</p>}
    </div>
  </aside>;
}

function ChatPanel({ t, locale, accountId, messages, canParticipate, capabilities, chatDraft, onChatDraft, chatSending, chatError, onSend, onClose }) {
  const canSend = capabilities.chat && canParticipate;
  const unavailable = !capabilities.chat ? t('Meeting chat is not available on this server.')
    : !canParticipate ? t('Chat is read-only here. Send messages and raise a hand in the host’s workspace.') : '';
  return <aside className="meet-call-panel meet-chat-panel" aria-label={t('Meeting chat')}>
    <header className="meet-panel-head">
      <h2>{t('In-call messages')}</h2>
      <button type="button" className="meet-panel-close" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={20} aria-hidden="true" /></button>
    </header>
    <div className="meet-panel-body meet-chat-body">
      <div className="meeting-chat-list" role="log" aria-live="polite">
        {messages.length ? <MeetingChatList messages={messages} accountId={accountId} locale={locale} t={t} /> : canSend ? <p className="meet-panel-empty">{t('No messages yet')}</p> : null}
      </div>
      {unavailable && <p className="meet-panel-empty meet-chat-unavailable">{unavailable}</p>}
    </div>
    {canSend && <form className="meet-chat-composer meeting-chat-composer" onSubmit={onSend}>
      <textarea className="v-field" rows={1} maxLength={2000} value={chatDraft} onChange={event => onChatDraft(event.target.value)}
        placeholder={t('Send a message')} aria-label={t('Send a message')}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
      <button type="submit" className="meet-chat-send" disabled={chatSending || !chatDraft.trim()} aria-label={t('Send')} title={t('Send')}>
        <Send size={18} aria-hidden="true" /><span className="sr-only">{t('Send')}</span>
      </button>
      {chatError && <p className="meet-inline-error" role="alert">{chatError}</p>}
    </form>}
  </aside>;
}

function HostControlsPanel({
  t, meeting, capabilities, accessBusy, muteAllBusy, onAccessChange, onMuteAll, onClose, mediaAvailable, signalMode,
}) {
  const canUpdate = capabilities.meetingUpdate;
  const canMute = capabilities.hostMute && mediaAvailable && (signalMode === 'room' || signalMode === 'local');
  const reason = t('Host controls aren\'t available on this server.');
  return <aside className="meet-call-panel meet-host-panel" aria-label={t('Host controls')}>
    <header className="meet-panel-head">
      <h2>{t('Host controls')}</h2>
      <button type="button" className="meet-panel-close" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={20} aria-hidden="true" /></button>
    </header>
    <div className="meet-panel-body">
      <p className="meet-panel-note">{t('Use these host settings to keep control of your meeting. Only hosts have access to these controls.')}</p>
      {!canUpdate && !capabilities.hostMute && <p className="meet-panel-empty">{reason}</p>}
      {canUpdate && <section className="meet-people-section" aria-labelledby="meet-host-access">
        <h3 id="meet-host-access">{t('Meeting access type')}</h3>
        <fieldset className="meet-settings-fieldset" disabled={Boolean(accessBusy)}>
          <legend className="sr-only">{t('Meeting access type')}</legend>
          <label className="meet-settings-option meet-host-radio">
            <input type="radio" name="meet-host-access-type" checked={!meeting.waitingRoom} onChange={() => onAccessChange('open')} />
            <span>
              <strong>{t('Open')}</strong>
              <small>{t('No one has to ask to join. Anyone with the meeting link or code can join.')}</small>
            </span>
          </label>
          <label className="meet-settings-option meet-host-radio">
            <input type="radio" name="meet-host-access-type" checked={Boolean(meeting.waitingRoom)} onChange={() => onAccessChange('trusted')} />
            <span>
              <strong>{t('Trusted')}</strong>
              <small>{t('People must ask to join. The host admits each person.')}</small>
            </span>
          </label>
        </fieldset>
      </section>}
      {capabilities.hostMute && <section className="meet-people-section" aria-labelledby="meet-host-media">
        <h3 id="meet-host-media">{t('Meeting controls')}</h3>
        <button type="button" className="meet-panel-action" disabled={!canMute || Boolean(muteAllBusy)} onClick={onMuteAll}
          title={!canMute ? t('Room signaling is unavailable.') : undefined}>
          {t('Mute everyone')}
        </button>
        {!canMute && <p className="meet-panel-note">{t('Room signaling is unavailable.')}</p>}
      </section>}
    </div>
  </aside>;
}

function LayoutDialog({ open, onOpenChange, settings, onChange, t, mediaAvailable }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="meet-dialog meet-layout-dialog">
      <DialogHeader>
        <DialogTitle>{t('Change layout')}</DialogTitle>
        <DialogDescription>{t('Selection is saved for future meetings')}</DialogDescription>
      </DialogHeader>
      <fieldset className="meet-settings-fieldset meet-layout-options">
        <legend className="sr-only">{t('Change layout')}</legend>
        <div className="meet-layout-radio-list">
          {MEETING_LAYOUTS.map(layout => <label key={layout} className="meet-settings-option">
            <input type="radio" name="meet-layout" value={layout} checked={settings.layoutMode === layout} onChange={() => onChange({ layoutMode: layout })} />
            <span>{t(MEETING_LAYOUT_LABEL_KEYS[layout])}</span>
          </label>)}
        </div>
      </fieldset>
      <label className="meet-layout-tiles">
        <span>{t('Tiles')}</span>
        <span className="meet-settings-note">{t('Maximum tiles to display, depending on window size')}</span>
        <input type="range" min={MEETING_MAX_TILES.min} max={MEETING_MAX_TILES.max} value={settings.maxTiles}
          aria-label={t('Maximum tiles to display, depending on window size')}
          onChange={event => onChange({ maxTiles: Number(event.target.value) })} />
        <output>{settings.maxTiles}</output>
      </label>
      <label className="meet-settings-option">
        <input type="checkbox" checked={settings.hideTilesWithoutVideo} disabled={!mediaAvailable}
          onChange={event => onChange({ hideTilesWithoutVideo: event.target.checked })} />
        <span>{t('Hide tiles without video')}</span>
      </label>
      {!mediaAvailable && <p className="meet-settings-note">{t('Video is unavailable, so there are no video tiles to hide.')}</p>}
    </DialogContent>
  </Dialog>;
}

function SendMeetingToChatDialog({ meeting, accountId, t, client, locale, onClose, onSent }) {
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = Boolean(meeting);
  const canSend = Boolean(meeting && client && typeof client.conversations === 'function' && typeof client.sendMessage === 'function');
  useEffect(() => { if (open) { setTarget(''); setNote(''); setError(''); setBusy(false); } }, [open]);
  const conversationsQuery = useQuery({
    queryKey: ['apps-meetings', 'messages', 'conversations'], enabled: open && canSend, retry: false,
    queryFn: ({ signal }) => client.conversations(signal),
  });
  const conversations = (conversationsQuery.data?.conversations || conversationsQuery.data?.items || []).filter(row => row && row.id);
  async function send() {
    if (!canSend || !target || busy) return;
    setBusy(true); setError('');
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const link = meetingInviteLink(origin, meeting);
      const invite = meetingInviteText(meeting, link, { title: t('Meeting link'), codeLabel: t('Code') });
      const body = note.trim() ? `${note.trim()}\n${invite}` : invite;
      await client.sendMessage(target, { body, replyToId: null, attachmentItemId: null });
      onSent?.();
    } catch (cause) { setError(cause?.message || t('Could not send to Chat.')); }
    finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={next => { if (!next && !busy) onClose?.(); }}>
    <DialogContent className="files-dialog meet-chat-dialog" lang={locale} closeDisabled={busy}>
      <DialogHeader>
        <DialogTitle>{t('Send to Chat')}</DialogTitle>
        <DialogDescription>{t('Send this meeting in a Chat conversation.')}</DialogDescription>
      </DialogHeader>
      {conversationsQuery.isPending && canSend && <p className="apps-muted" role="status">{t('Loading…')}</p>}
      {conversationsQuery.isError && <p className="files-dialog-error" role="alert">{t('Conversations could not be loaded.')}</p>}
      {conversationsQuery.isSuccess && conversations.length === 0 && <p className="apps-muted">{t('No conversations yet. Start one in Chat.')}</p>}
      {conversations.length > 0 && <>
        <label className="meet-chat-field"><span>{t('Conversation')}</span>
          <select className="v-field" value={target} onChange={event => setTarget(event.target.value)} aria-label={t('Conversation')}>
            <option value="">{t('Choose a conversation')}</option>
            {conversations.map(conversation => <option key={conversation.id} value={conversation.id}>{conversationName(conversation, accountId, t('Conversation'))}</option>)}
          </select>
        </label>
        <label className="meet-chat-field"><span>{t('Message (optional)')}</span>
          <textarea className="v-field" rows={3} value={note} maxLength={2000} onChange={event => setNote(event.target.value)} placeholder={t('Add a note')} />
        </label>
      </>}
      {error && <p className="files-dialog-error" role="alert">{error}</p>}
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => onClose?.()}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" type="button" busy={busy} disabled={!target || conversations.length === 0} onClick={() => void send()}>{t('Send')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ScheduleDialog({ open, onOpenChange, t, locale, initialDate, busy, error, onSubmit, client }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(initialDate);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('10:30');
  const [guests, setGuests] = useState('');
  const [waitingRoom, setWaitingRoom] = useState(true);
  const [people, setPeople] = useState([]);
  const canSearchPeople = Boolean(client && typeof client.workspaceDirectory === 'function');
  const guestTerm = guests.split(/[,;\n]/).pop().trim();
  const chosenEmails = useMemo(() => new Set(guests.split(/[\s,;]+/).map(value => value.trim().toLowerCase()).filter(Boolean)), [guests]);
  useEffect(() => {
    if (!open) return;
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    const rounded = Math.ceil((minutes + 15) / 30) * 30;
    const startMinutes = Math.min(rounded, 23 * 60);
    const endMinutes = Math.min(startMinutes + 30, 23 * 60 + 30);
    const pad = value => String(value).padStart(2, '0');
    setTitle('');
    setDate(initialDate);
    setStartTime(`${pad(Math.floor(startMinutes / 60) % 24)}:${pad(startMinutes % 60)}`);
    setEndTime(`${pad(Math.floor(endMinutes / 60) % 24)}:${pad(endMinutes % 60)}`);
    setGuests('');
    setWaitingRoom(true);
    setPeople([]);
  }, [open, initialDate]);
  useEffect(() => {
    if (!open || !canSearchPeople || guestTerm.length < 2) { setPeople([]); return undefined; }
    const controller = new AbortController();
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const result = await client.workspaceDirectory(guestTerm, controller.signal);
        if (cancelled) return;
        const rows = Array.isArray(result?.people) ? result.people : [];
        setPeople(rows.filter(person => person?.email && !chosenEmails.has(String(person.email).toLowerCase())).slice(0, 8));
      } catch {
        if (!cancelled) setPeople([]);
      }
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [open, canSearchPeople, guestTerm, client, chosenEmails]);
  function addGuest(email) {
    const parts = guests.split(/[,;\n]/);
    parts.pop();
    const next = [...parts.map(value => value.trim()).filter(Boolean), email];
    setGuests(next.join(', '));
    setPeople([]);
  }
  const zone = formatMeetingTimeZone(new Date(), locale) || meetingTimeZone(locale);
  function submit(event) {
    event.preventDefault();
    onSubmit({ title: title.trim(), date, startTime, endTime, guests, waitingRoom });
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="meet-dialog meet-schedule-dialog">
      <DialogHeader>
        <DialogTitle>{t('Schedule meeting')}</DialogTitle>
        <DialogDescription>{t('Schedule in Calendar')}</DialogDescription>
      </DialogHeader>
      <form className="meet-form" onSubmit={submit}>
        <label className="meet-field">
          <span>{t('Title')}</span>
          <input type="text" value={title} onChange={event => setTitle(event.target.value)} placeholder={t('Add title')} aria-label={t('Title')} maxLength={180} required />
        </label>
        <div className="meet-form-row">
          <label className="meet-field">
            <span>{t('Date')}</span>
            <input type="date" value={date} onChange={event => setDate(event.target.value)} aria-label={t('Date')} required />
          </label>
          <label className="meet-field">
            <span>{t('Start time')}</span>
            <input type="time" value={startTime} onChange={event => setStartTime(event.target.value)} aria-label={t('Start time')} required />
          </label>
          <label className="meet-field">
            <span>{t('End time')}</span>
            <input type="time" value={endTime} onChange={event => setEndTime(event.target.value)} aria-label={t('End time')} required />
          </label>
        </div>
        {zone && <p className="meet-settings-note">{t('Time zone')}: {zone}</p>}
        <label className="meet-field">
          <span>{t('Add guests')}</span>
          <input type="text" value={guests} onChange={event => setGuests(event.target.value)}
            placeholder={t('Enter email addresses')} aria-label={t('Add guests')} autoComplete="off" />
        </label>
        {people.length > 0 && <div className="meet-guest-suggestions">
          <p className="meet-guest-suggestions-label">{t('Suggested people')}</p>
          <ul role="listbox" aria-label={t('Suggested people')}>
            {people.map(person => <li key={person.uid || person.email}>
              <button type="button" role="option" aria-selected="false" className="meet-guest-suggestion"
                onMouseDown={event => event.preventDefault()} onClick={() => addGuest(person.email)}>
                <span className="meet-guest-suggestion-avatar" aria-hidden="true">{(person.displayName || person.email).slice(0, 1).toUpperCase()}</span>
                <span className="meet-guest-suggestion-text">
                  <strong>{person.displayName || person.email}</strong>
                  {person.displayName && <small>{person.email}</small>}
                </span>
              </button>
            </li>)}
          </ul>
        </div>}
        <label className="meet-settings-option">
          <input type="checkbox" checked={waitingRoom} onChange={event => setWaitingRoom(event.target.checked)} />
          <span>{t('Use waiting room')}</span>
        </label>
        {error && <p className="files-dialog-error meet-inline-error" role="alert">{error}</p>}
        <DialogFooter className="meet-dialog-actions">
          <ProductAction variant="secondary" type="button" onClick={() => onOpenChange(false)}>{t('Cancel')}</ProductAction>
          <ProductAction variant="primary" type="submit" busy={busy}>{t('Schedule')}</ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function DeleteDialog({ target, t, busy, onClose, onConfirm }) {
  const scheduled = target?.status !== 'ended';
  return <Dialog open={Boolean(target)} onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="meet-dialog meet-delete-dialog">
      <DialogHeader>
        <DialogTitle>{scheduled ? t('Cancel meeting?') : t('Delete meeting?')}</DialogTitle>
        <DialogDescription>
          {scheduled ? t('This cancels the scheduled meeting and deletes its join link.') : t('This permanently deletes the meeting and its in-call messages.')}
        </DialogDescription>
      </DialogHeader>
      <p className="meet-delete-title">{target?.title}</p>
      <DialogFooter className="meet-dialog-actions">
        <ProductAction variant="secondary" type="button" disabled={busy} onClick={onClose}>{t('Cancel')}</ProductAction>
        <ProductAction variant="primary" type="button" busy={busy} onClick={onConfirm}>{scheduled ? t('Cancel meeting') : t('Delete meeting')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function AddPeopleDialog({ open, onOpenChange, t, capabilities, busy, error, onAdd, onCopyJoiningInfo }) {
  const [emails, setEmails] = useState('');
  useEffect(() => { if (open) setEmails(''); }, [open]);
  function submit(event) {
    event.preventDefault();
    const list = emails.split(/[\s,;]+/).map(value => value.trim()).filter(Boolean);
    onAdd(list);
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="meet-dialog meet-add-people-dialog">
      <DialogHeader>
        <DialogTitle>{t('Add people')}</DialogTitle>
        <DialogDescription>{t('Invite verified Visionary accounts to this meeting.')}</DialogDescription>
      </DialogHeader>
      <form className="meet-form" onSubmit={submit}>
        <label className="meet-field">
          <span>{t('Add people by email')}</span>
          <input type="text" value={emails} onChange={event => setEmails(event.target.value)}
            placeholder={t('Enter email addresses')} aria-label={t('Add people by email')}
            disabled={!capabilities.addParticipants} autoComplete="off" />
        </label>
        {!capabilities.addParticipants && <p className="meet-settings-note">{t('Adding people isn\'t available on this server.')}</p>}
        {capabilities.addParticipants && <p className="meet-settings-note">{t('Separate email addresses with commas.')}</p>}
        {error && <p className="files-dialog-error meet-inline-error" role="alert">{error}</p>}
        <div className="meet-add-people-link">
          <ProductAction variant="secondary" type="button" onClick={onCopyJoiningInfo}>
            <Copy size={15} aria-hidden="true" />{t('Copy joining info')}
          </ProductAction>
        </div>
        <DialogFooter className="meet-dialog-actions">
          <ProductAction variant="secondary" type="button" onClick={() => onOpenChange(false)}>{t('Done')}</ProductAction>
          {capabilities.addParticipants && <ProductAction variant="primary" type="submit" busy={busy}>{t('Add')}</ProductAction>}
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function MeetingRecovery({ t, target, issue, retryAt, busy, onRetry, onHome, onLeave, onEnd }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (retryAt <= Date.now()) return undefined;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);
  const seconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const blocked = Boolean(busy || seconds);
  const heading = issue === 'end' ? t('Meeting could not be ended.')
    : issue === 'leave' ? t('Could not leave the meeting.')
    : issue === 'device' ? t('You’re disconnected on this device.') : t('Meetings could not be loaded.');
  return <div className="meet-full-state">
    <div className="meet-center-screen">
      <h1 role="alert">{heading}</h1>
      {target?.host && <p>{t('You’re disconnected. The meeting may still be open for others.')}</p>}
      {target && !target.host && issue !== 'device' && <p>{t('You’re disconnected on this device.')}</p>}
      {seconds > 0 && <p role="timer">{t('Try again in {seconds} seconds.', { seconds })}</p>}
      {target?.host && <ProductAction variant="primary" className="meet-end-all-btn" disabled={blocked} onClick={onEnd}>{t('End meeting for all')}</ProductAction>}
      {target && <ProductAction variant="secondary" disabled={blocked} onClick={onLeave}>{t('Leave meeting')}</ProductAction>}
      <ProductAction variant={target ? 'quiet' : 'primary'} disabled={blocked} onClick={onRetry}>{t('Try again')}</ProductAction>
      <ProductAction variant="quiet" disabled={busy} onClick={onHome}>{t('Back to home')}</ProductAction>
    </div>
  </div>;
}

function LeaveDialog({ open, onOpenChange, host, t, onLeave, onEnd, onDisconnect, leaveBusy, endBusy }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="meet-dialog meet-dialog-dark meet-leave-dialog">
      <DialogHeader>
        <DialogTitle>{t('Leave call')}</DialogTitle>
        <DialogDescription className="sr-only">{t('Leave call')}</DialogDescription>
      </DialogHeader>
      <DialogFooter className="meet-dialog-actions">
        <ProductAction variant="quiet" onClick={onDisconnect}>{t('Disconnect on this device')}</ProductAction>
        <ProductAction variant="secondary" busy={leaveBusy} disabled={endBusy} onClick={onLeave}>{t('Leave meeting')}</ProductAction>
        {host && <ProductAction variant="primary" className="meet-end-all-btn" busy={endBusy} disabled={leaveBusy} onClick={onEnd}>{t('End meeting for all')}</ProductAction>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ShortcutsDialog({ open, onOpenChange, t }) {
  const rows = [
    ['Shift+?', 'Open keyboard shortcuts'],
    ['c', 'Show or hide captions'],
    ['Shift+M', 'Open picture-in-picture'],
    ['Ctrl/⌘+E', 'Turn camera on or off'],
    ['Ctrl/⌘+Alt+T', 'Start presenting'],
    ['Ctrl/⌘+D', 'Mute or unmute your microphone'],
    ['Ctrl/⌘+Alt+K', 'Increase participant tiles'],
    ['Ctrl/⌘+Alt+J', 'Decrease participant tiles'],
    ['Ctrl/⌘+Alt+C', 'Show or hide meeting chat window'],
    ['Ctrl/⌘+Alt+P', 'Show or hide participants'],
    ['Ctrl/⌘+Alt+H', 'Raise or lower your hand'],
    ['Ctrl/⌘+Alt+M', 'Minimize or expand your video'],
    ['Ctrl/⌘+Alt+S', 'Announce who is currently speaking'],
    ['Ctrl/⌘+Alt+I', 'Announce current info about the room'],
    ['Shift+R', 'Change how you want to hear reactions'],
  ];
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="meet-dialog meet-dialog-dark meet-shortcuts-dialog">
      <DialogHeader>
        <DialogTitle>{t('Keyboard shortcuts')}</DialogTitle>
        <DialogDescription>{t('Use these shortcuts in a meeting.')}</DialogDescription>
      </DialogHeader>
      <div className="meet-shortcuts-grid">
        {rows.map(([keys, label]) => <div key={keys + label} className="meet-shortcut-row">
          <kbd>{keys}</kbd><span>{t(label)}</span>
        </div>)}
      </div>
      <DialogFooter className="meet-dialog-actions">
        <ProductAction variant="primary" type="button" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function SettingsPanel({
  open, mode, section, onSectionChange, settings, onChange, onClose, t, devices, onSwitchAudioInput,
  onSwitchCamera, onSwitchCameraFacing, onResolutionChange, onCaptionsChange, onCaptionsLanguage, onTestSpeaker,
  onRequestNotifications, mediaSnapshot, capabilities, notificationPermission,
}) {
  useEffect(() => {
    if (!open) return undefined;
    function onKeyDown(event) { if (event.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);
  if (!open) return null;
  const speakerSupported = typeof globalThis.HTMLMediaElement !== 'undefined' && 'setSinkId' in globalThis.HTMLMediaElement.prototype;
  const captionsSupported = meetingSpeechSupported();
  const captionsReady = captionsSupported && Boolean(capabilities?.captions);
  const callSections = [['audio', 'Audio'], ['video', 'Video'], ['general', 'General'], ['captions', 'Captions'], ['reactions', 'Reactions']];
  const current = mode === 'home' ? 'appearance' : section;
  const micLevel = Math.round(Math.max(0, Math.min(1, Number(mediaSnapshot?.micLevel) || 0)) * 100);
  const hasCameraPreview = Boolean(mediaSnapshot?.localStream && mediaSnapshot?.cameraOn
    && mediaSnapshot.localStream.getVideoTracks?.().some(track => track.readyState === 'live'));
  const reactionsReady = Boolean(capabilities?.reactions);
  return <>
    <div className="meet-settings-backdrop" aria-hidden="true" onClick={onClose} />
    <aside className="meet-settings-panel meet-settings-modal" role="dialog" aria-modal="true" aria-label={t('Settings')}>
      <header className="meet-settings-head">
        <h2>{t('Settings')}</h2>
        <button type="button" className="meet-panel-close" onClick={onClose} aria-label={t('Close')} title={t('Close')}><X size={20} aria-hidden="true" /></button>
      </header>
      <div className="meet-settings-layout">
        <nav className="meet-settings-nav" aria-label={t('Settings')}>
          {mode === 'home'
            ? <button type="button" aria-current="page">{t('Appearance')}</button>
            : callSections.map(([key, label]) => <button key={key} type="button" aria-current={current === key ? 'page' : undefined} onClick={() => onSectionChange(key)}>{t(label)}</button>)}
        </nav>
        <div className="meet-settings-content">
          {mode === 'home' && <>
            <h3>{t('Appearance')}</h3>
            <fieldset className="meet-settings-fieldset">
              <legend className="sr-only">{t('Appearance')}</legend>
              {[['browser', 'Browser default'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) =>
                <label key={value} className="meet-settings-option">
                  <input type="radio" name="meet-theme" value={value} checked={settings.theme === value} onChange={() => onChange({ theme: value })} />
                  <span>{t(label)}</span>
                </label>)}
            </fieldset>
          </>}
          {mode === 'call' && current === 'audio' && <>
            <h3>{t('Audio')}</h3>
            <label className="meet-setting-field">
              <span>{t('Microphone')}</span>
              <select aria-label={t('Microphone')} value={settings.microphoneId} disabled={!capabilities?.mediaAvailable}
                onChange={event => onSwitchAudioInput(event.target.value)}>
                <option value="">{t('Default')}</option>
                {(devices?.audioInputs || []).map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t('Microphone')} ${index + 1}`}</option>)}
              </select>
            </label>
            <div className="meet-mic-meter" role="meter" aria-label={t('Microphone level')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={micLevel}>
              <span style={{ width: `${micLevel}%` }} />
            </div>
            {mediaSnapshot?.audioError && <p className="meet-settings-note meet-settings-error" role="alert">{t(mediaSnapshot.audioError)}</p>}
            <label className="meet-settings-option meet-settings-toggle-row">
              <span>
                <strong>{t('Push to talk')}</strong>
                <small>{t('Press and hold spacebar to unmute your mic')}</small>
              </span>
              <input type="checkbox" checked={settings.pushToTalk} disabled={!capabilities?.mediaAvailable}
                onChange={event => onChange({ pushToTalk: event.target.checked })} />
            </label>
            <label className="meet-setting-field">
              <span>{t('Speaker')}</span>
              <div className="meet-setting-with-action">
                <select aria-label={t('Speaker')} value={settings.speakerId} disabled={!speakerSupported || !capabilities?.mediaAvailable}
                  onChange={event => onChange({ speakerId: event.target.value })}>
                  {!speakerSupported && <option value="">{t('Unavailable')}</option>}
                  {speakerSupported && <option value="">{t('Default')}</option>}
                  {speakerSupported && (devices?.audioOutputs || []).map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t('Speaker')} ${index + 1}`}</option>)}
                </select>
                <button type="button" className="meet-panel-action" onClick={onTestSpeaker} disabled={!speakerSupported || !capabilities?.mediaAvailable}>{t('Test')}</button>
              </div>
            </label>
            {!speakerSupported && <p className="meet-settings-note">{t('Speaker selection isn\'t supported in this browser.')}</p>}
            {!capabilities?.mediaAvailable && <p className="meet-settings-note">{t('Audio settings are unavailable until a calling service is configured.')}</p>}
          </>}
          {mode === 'call' && current === 'video' && <>
            <h3>{t('Video')}</h3>
            <label className="meet-setting-field">
              <span>{t('Camera')}</span>
              <div className="meet-setting-with-action">
                <select aria-label={t('Camera')} value={settings.cameraId} disabled={!capabilities?.mediaAvailable}
                  onChange={event => onSwitchCamera(event.target.value)}>
                  <option value="">{t('Default')}</option>
                  {(devices?.videoInputs || []).map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `${t('Camera')} ${index + 1}`}</option>)}
                </select>
                <button type="button" className="meet-panel-action" onClick={onSwitchCameraFacing}
                  disabled={!capabilities?.mediaAvailable || (devices?.videoInputs || []).length < 2}
                  title={(devices?.videoInputs || []).length < 2 ? t('No other camera was found.') : t('Switch camera')}>
                  <SwitchCamera size={15} aria-hidden="true" />{t('Switch camera')}
                </button>
              </div>
            </label>
            <div className="meet-settings-video-preview">
              {hasCameraPreview
                ? <VideoSurface stream={mediaSnapshot.localStream} muted mirrored={settings.mirrorSelf} t={t} />
                : <span>{t('Camera is off')}</span>}
            </div>
            {mediaSnapshot?.videoError && <p className="meet-settings-note meet-settings-error" role="alert">{t(mediaSnapshot.videoError)}</p>}
            <label className="meet-setting-field">
              <span>{t('Send resolution (maximum)')}</span>
              <select aria-label={t('Send resolution (maximum)')} value={settings.sendResolution} disabled={!capabilities?.mediaAvailable}
                onChange={event => onResolutionChange(event.target.value)}>
                {MEETING_RESOLUTIONS.map(item => <option key={item.value} value={item.value}>{t(item.labelKey)}</option>)}
              </select>
            </label>
            <label className="meet-settings-option">
              <input type="checkbox" checked={settings.mirrorSelf} disabled={!capabilities?.mediaAvailable}
                onChange={event => onChange({ mirrorSelf: event.target.checked })} />
              <span>{t('Mirror my video')}</span>
            </label>
            {capabilities?.mediaAvailable && capabilities?.turn === false && <p className="meet-settings-note">{t('Calls use direct peer-to-peer connections without a TURN relay.')}</p>}
            {!capabilities?.mediaAvailable && <p className="meet-settings-note">{t('Video settings are unavailable until a calling service is configured.')}</p>}
          </>}
          {mode === 'call' && current === 'general' && <>
            <h3>{t('General')}</h3>
            <label className="meet-settings-option meet-settings-toggle-row">
              <span>
                <strong>{t('Desktop notifications')}</strong>
                <small>{t('Notify me when a scheduled meeting starts.')}</small>
              </span>
              <input type="checkbox" checked={settings.notificationsOn} onChange={event => {
                onChange({ notificationsOn: event.target.checked });
                if (event.target.checked) onRequestNotifications?.();
              }} />
            </label>
            {notificationPermission === 'denied' && <p className="meet-settings-note meet-settings-error">{t('Desktop notifications are blocked in this browser.')}</p>}
            <label className="meet-settings-option meet-settings-toggle-row">
              <span>
                <strong>{t('Leave empty calls')}</strong>
                <small>{t('Removes you from a call after a few minutes if no one else joins')}</small>
              </span>
              <input type="checkbox" checked={settings.leaveEmptyCalls} onChange={event => onChange({ leaveEmptyCalls: event.target.checked })} />
            </label>
          </>}
          {mode === 'call' && current === 'captions' && <>
            <h3>{t('Captions')}</h3>
            <label className="meet-setting-field">
              <span>{t('Language of the meeting')}</span>
              <select aria-label={t('Language of the meeting')} value={settings.captionsLanguage} disabled={!captionsReady}
                onChange={event => onCaptionsLanguage(event.target.value)}>
                {MEETING_CAPTIONS_LANGUAGES.map(item => <option key={item.value} value={item.value}>{t(item.labelKey)}</option>)}
              </select>
            </label>
            <fieldset className="meet-settings-fieldset" disabled={!captionsReady}>
              <legend className="sr-only">{t('Captions')}</legend>
              <label className="meet-settings-option">
                <input type="radio" name="meet-captions-mode" checked={!settings.captionsOn} onChange={() => onCaptionsChange(false)} />
                <span>{t('No captions')}</span>
              </label>
              <label className="meet-settings-option">
                <input type="radio" name="meet-captions-mode" checked={Boolean(settings.captionsOn)} onChange={() => onCaptionsChange(true)} />
                <span>{t('Live captions')}</span>
              </label>
            </fieldset>
            <p className="meet-settings-note">{t('Shows you captions for speech in the language of the meeting.')}</p>
            {!captionsSupported && <p className="meet-settings-note meet-settings-error">{t('Captions aren\'t available in this browser.')}</p>}
            {captionsSupported && !capabilities?.captions && <p className="meet-settings-note meet-settings-error">{t('Captions aren\'t available on this server.')}</p>}
            {mediaSnapshot?.captionError && <p className="meet-settings-note meet-settings-error" role="alert">{t(mediaSnapshot.captionError)}</p>}
          </>}
          {mode === 'call' && current === 'reactions' && <>
            <h3>{t('Reactions')}</h3>
            <label className="meet-settings-option"><input type="checkbox" disabled={!reactionsReady} checked={settings.reactionsEnabled} onChange={event => onChange({ reactionsEnabled: event.target.checked })} /><span>{t('Get reactions from others')}</span></label>
            <label className="meet-settings-option"><input type="checkbox" disabled={!reactionsReady} checked={settings.reactionAnimations} onChange={event => onChange({ reactionAnimations: event.target.checked })} /><span>{t('Set animations')}</span></label>
            <label className="meet-settings-option"><input type="checkbox" disabled={!reactionsReady} checked={settings.reactionSounds} onChange={event => onChange({ reactionSounds: event.target.checked })} /><span>{t('Set notification sounds')}</span></label>
            {!reactionsReady && <p className="meet-settings-note">{t('Reactions aren\'t available on this server.')}</p>}
          </>}
        </div>
      </div>
    </aside>
  </>;
}

function MeetingLoadingScreen({ t }) {
  return <div className="meet-full-state">
    <div className="meet-center-screen" role="status">
      <h1>{t('Getting ready...')}</h1>
      <p>{t('You\'ll be able to join in just a moment')}</p>
      <span className="meet-spinner" aria-hidden="true" />
    </div>
  </div>;
}

export default function WorkspaceMeetings() {
  const { ctx, workspace } = useWorkspace();
  const { account } = useAuth();
  return <ScopedMeetings key={JSON.stringify([account?.id, ctx?.workspaceId])} ctx={ctx} workspace={workspace} />;
}

function ScopedMeetings({ ctx, workspace }) {
  const { account, user } = useAuth();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const activeId = params.get('meeting');
  const activeCode = normalizeMeetingCode(params.get('code'));
  const callsView = !activeId && params.get('view') === 'calls';

  const [joinCode, setJoinCode] = useState('');
  const [joinByCodeBusy, setJoinByCodeBusy] = useState(false);
  const [homeJoinError, setHomeJoinError] = useState('');
  const [selectedDay, setSelectedDay] = useState(() => localDateKey(new Date()));
  const [pastOpen, setPastOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const datePopoverRef = useRef(null);
  const [creating, setCreating] = useState('');
  const [createdMeeting, setCreatedMeeting] = useState(null);
  const [chatMeeting, setChatMeeting] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [settings, setSettings] = useState(() => normalizeMeetingSettings(null));
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsScope, setSettingsScope] = useState('home');
  const [settingsSection, setSettingsSection] = useState('appearance');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [panel, setPanel] = useState(null);
  const [notice, setNotice] = useState('');
  const [joinError, setJoinError] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [admitBusy, setAdmitBusy] = useState('');
  const [denyBusy, setDenyBusy] = useState('');
  const [removeBusy, setRemoveBusy] = useState('');
  const [muteBusy, setMuteBusy] = useState('');
  const [lowerBusy, setLowerBusy] = useState('');
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [endBusy, setEndBusy] = useState(false);
  const [handBusy, setHandBusy] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const [notificationPrompt, setNotificationPrompt] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState(() => (typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'unsupported'));
  const [systemDark, setSystemDark] = useState(false);
  const [invite, setPendingInvite] = useState(null);
  const pendingInvite = activeId && invite?.meetingId === activeId ? invite : null;
  const [issue, setIssue] = useState(null);
  const interrupted = Boolean(issue && issue.meetingId === activeId);
  const [inviteLookupFailed, setInviteLookupFailed] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [mediaSnapshot, setMediaSnapshot] = useState(null);
  const initialMediaPrefsRef = useRef(null);
  const [devices, setDevices] = useState({ audioInputs: [], videoInputs: [], audioOutputs: [] });
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [reactionFeed, setReactionFeed] = useState([]);
  const [captionLines, setCaptionLines] = useState([]);
  const [pinnedUid, setPinnedUid] = useState('');
  const [tilePage, setTilePage] = useState(0);
  const [selfMinimized, setSelfMinimized] = useState(false);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [accessBusy, setAccessBusy] = useState(false);
  const [muteAllBusy, setMuteAllBusy] = useState(false);

  const accountRef = useRef(account);
  accountRef.current = account;
  const workspaceRef = useRef(ctx?.workspaceId);
  workspaceRef.current = ctx?.workspaceId;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const meetingRef = useRef(null);
  const presentRef = useRef([]);
  const mediaSnapshotRef = useRef(null);
  mediaSnapshotRef.current = mediaSnapshot;
  const mediaSessionRef = useRef(null);
  const chimeRef = useRef(null);
  const videoElementsRef = useRef(new Map());
  const reactionTimersRef = useRef(new Map());
  const captionClearTimerRef = useRef(null);
  const spaceHeldRef = useRef(false);
  const callbacksRef = useRef({});
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const manage = useMemo(() => createMeetingsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const computer = computerWorkspace();
  const listQuery = useQuery({
    queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'list'],
    enabled: Boolean(account?.id && ctx?.workspaceId && (!activeId || (activeCode && !pendingInvite && !interrupted))),
    retry: false, refetchOnWindowFocus: !activeId, refetchOnReconnect: !activeId,
    refetchInterval: query => meetingPollInterval(query, { list: true, active: Boolean(activeId) }),
    queryFn: ({ signal }) => client.meetings(signal),
  });
  const detailKey = ['apps-meetings', account?.id, ctx?.workspaceId, 'detail', activeId];
  const detailQuery = useQuery({
    queryKey: detailKey,
    enabled: Boolean(account?.id && ctx?.workspaceId && activeId && !pendingInvite && !interrupted),
    retry: false, staleTime: 2000, refetchOnWindowFocus: false, refetchOnReconnect: false,
    refetchInterval: query => meetingPollInterval(query, { computer }),
    queryFn: ({ signal }) => client.meeting(activeId, signal),
  });
  const retryAt = Math.max(interrupted ? issue.retryAt : 0,
    meetingRetryAt(detailQuery.error, detailQuery.errorUpdatedAt), meetingRetryAt(listQuery.error, listQuery.errorUpdatedAt));
  const exitTarget = meetingExitTarget(detailQuery.data, activeId, account?.id, detailQuery.error || (interrupted ? issue : null));
  const rawMeetings = listQuery.data?.meetings;
  const serverFeatures = listQuery.data?.features && typeof listQuery.data.features === 'object' ? listQuery.data.features : {};
  const meetings = useMemo(() => Array.isArray(rawMeetings) ? rawMeetings : [], [rawMeetings]);
  // A list entry cannot stand in for current room authorization.
  const meeting = pendingInvite || detailQuery.isError ? null : detailQuery.data || null;
  const prejoinMeeting = meeting || (pendingInvite ? {
    id: pendingInvite.meetingId, title: pendingInvite.title, joinCode: pendingInvite.joinCode,
    scheduledAt: pendingInvite.scheduledAt, waitingRoom: pendingInvite.waitingRoom, status: pendingInvite.status,
    host: false, participants: [], messages: [], media: null, features: {},
  } : null);
  const self = meetingSelf(meeting, account?.id);
  const presence = meetingPresence(meeting?.participants);
  const waiting = presence.waiting;
  const present = presence.present;
  const raisedHands = presence.raisedHands;
  const chatMessages = meetingChatView(meeting);
  const capabilities = meetingCapabilities(meeting);
  const codeLookupAvailable = Boolean(capabilities.codeLookup || serverFeatures.codeLookup === true);
  const serverMediaMesh = Boolean(serverFeatures.mediaMesh === true);
  const mediaCapabilities = useMemo(() => meetingMediaCapabilities(meeting?.media), [meeting?.media]);
  const ended = meeting?.status === 'ended';
  const startPending = Boolean(meeting?.host && meeting.status === 'scheduled');
  const joined = Boolean(meeting && !ended && !startPending && self?.state === 'joined');
  const canParticipate = joined && workspace?.id === ctx?.workspaceId && meetingParticipationAllowed(meeting, account?.id, workspace);
  const canToggleHand = canParticipate && capabilities.hands;
  const todayKey = localDateKey(new Date());
  const sections = useMemo(() => meetingDaySections(meetings, selectedDay), [meetings, selectedDay]);
  const displayName = user?.full_name || user?.email || t('Account');
  const contact = user?.email || user?.phone_number || '';
  const selfName = user?.full_name || user?.email || t('You');
  const resolvedTheme = settings.theme === 'dark' || (settings.theme === 'browser' && systemDark) ? 'dark' : 'light';
  const rootMode = activeId
    ? (pendingInvite && !meeting ? (pendingInvite.status === 'ended' ? 'ended' : 'prejoin')
      : (interrupted && !ended) || detailQuery.isError
        ? (!interrupted && detailQuery.error?.status === 404 && activeCode && !detailQuery.data && !meetings.some(row => row.id === activeId)
          && (codeLookupAvailable || listQuery.isPending) && !inviteLookupFailed ? 'loading' : 'error')
        : meeting ? (ended ? 'ended' : self?.state === 'waiting' ? 'waiting' : self?.state === 'denied' ? 'denied'
          : self?.state === 'removed' ? 'removed' : joined ? 'call' : 'prejoin') : 'loading')
    : callsView ? 'calls' : 'home';
  const isCall = rootMode === 'call';
  const meetingRefValue = meeting || prejoinMeeting;
  meetingRef.current = meetingRefValue;
  presentRef.current = present;
  const remoteByUid = useMemo(() => {
    const map = new Map();
    for (const remote of mediaSnapshot?.remotes || []) {
      if (!remote?.uid) continue;
      const existing = map.get(remote.uid);
      const hasVideo = remote.stream?.getVideoTracks?.().some(track => track.readyState === 'live');
      const existingVideo = existing?.stream?.getVideoTracks?.().some(track => track.readyState === 'live');
      if (!existing || (!existingVideo && hasVideo)) map.set(remote.uid, remote);
    }
    return map;
  }, [mediaSnapshot?.remotes]);
  const presenceByUid = useMemo(() => {
    const map = new Map();
    for (const [uid, remote] of remoteByUid) map.set(uid, remote.presence);
    return map;
  }, [remoteByUid]);
  const speakingUids = useMemo(() => {
    const list = [];
    if (mediaSnapshot?.selfSpeaking) list.push(account?.id);
    for (const [uid, remote] of remoteByUid) if (remote.presence?.speaking) list.push(uid);
    return list.filter(Boolean);
  }, [mediaSnapshot?.selfSpeaking, remoteByUid, account?.id]);
  const mediaAvailable = Boolean(capabilities.media && mediaCapabilities.available && typeof globalThis.MediaStream === 'function');

  function updateSettings(patch) { setSettings(current => normalizeMeetingSettings({ ...current, ...patch })); }
  function openSettings(scope, section) {
    setSettingsScope(scope);
    setSettingsSection(section || (scope === 'home' ? 'appearance' : 'audio'));
    setSettingsOpen(true);
  }
  function togglePanel(next) { setPanel(current => current === next ? null : next); }
  function showMeetings() { setHomeJoinError(''); setNotice(''); setPendingInvite(null); setParams({}); }
  function showCalls() { setHomeJoinError(''); setNotice(''); setPendingInvite(null); setParams({ view: 'calls' }); }
  function openMeeting(id) { setHomeJoinError(''); setNotice(''); setPendingInvite(null); setParams({ meeting: id }); }
  function inviteUrlFor(target) {
    if (!target?.id) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return meetingInviteLink(origin, { ...target, id: target.id || target.meetingId });
  }
  function joiningInfoFor(target) {
    if (!target) return '';
    return meetingInviteText({ ...target, id: target.id || target.meetingId }, inviteUrlFor(target), { title: t('Meeting link'), codeLabel: t('Code') });
  }
  function joiningInfoDisplayFor(target) {
    if (!target) return '';
    const link = inviteUrlFor(target);
    return [
      link ? `${t('Meeting link')}: ${link}` : '',
      target.joinCode ? `${t('Code')}: ${target.joinCode}` : '',
    ].filter(Boolean).join('\n');
  }
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'list'] }),
      ...(activeId ? [queryClient.invalidateQueries({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'detail', activeId] })] : []),
    ]);
  }
  const refreshDevices = useCallback(async () => {
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!media?.enumerateDevices) return;
    try {
      const list = await media.enumerateDevices();
      setDevices({
        audioInputs: list.filter(device => device.kind === 'audioinput').map(device => ({ deviceId: device.deviceId, label: device.label || '' })),
        videoInputs: list.filter(device => device.kind === 'videoinput').map(device => ({ deviceId: device.deviceId, label: device.label || '' })),
        audioOutputs: list.filter(device => device.kind === 'audiooutput').map(device => ({ deviceId: device.deviceId, label: device.label || '' })),
      });
    } catch { /* device list unavailable */ }
  }, []);

  // Home, settings, theme and notification lifecycle.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystemDark(media.matches);
    sync();
    media.addEventListener?.('change', sync);
    return () => media.removeEventListener?.('change', sync);
  }, []);
  useEffect(() => {
    setSettings(parseMeetingSettings(readMeetingSettings()));
    setSettingsLoaded(true);
  }, []);
  useEffect(() => {
    if (!settingsLoaded) return;
    cacheMeetingSettings(settings);
  }, [settings, settingsLoaded]);
  useEffect(() => {
    setIssue(null);
    if (initialMediaPrefsRef.current?.meetingId !== activeId) initialMediaPrefsRef.current = null;
    setPendingInvite(current => current?.meetingId === activeId ? current : null);
    setJoinError(''); setChatDraft(''); setChatError(''); setPanel(null); setLeaveOpen(false); setShortcutsOpen(false);
    setLayoutOpen(false); setInviteOpen(false); setInviteError(''); setReactionPickerOpen(false); setPinnedUid('');
    setTilePage(0); setSelfMinimized(false); setPeopleSearch(''); setInviteLookupFailed(false);
  }, [activeId]);
  useEffect(() => { setPastOpen(false); setCalendarOpen(false); }, [selectedDay]);
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      if (window.Notification.permission === 'default' && !readMeetingNotificationDismissed()) setNotificationPrompt(true);
    } catch { /* Notification unavailable */ }
  }, []);
  useEffect(() => {
    if (!calendarOpen) return undefined;
    function onPointerDown(event) { if (datePopoverRef.current && !datePopoverRef.current.contains(event.target)) setCalendarOpen(false); }
    function onKeyDown(event) { if (event.key === 'Escape') setCalendarOpen(false); }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('pointerdown', onPointerDown); document.removeEventListener('keydown', onKeyDown); };
  }, [calendarOpen]);
  useEffect(() => {
    if (selectedDay) setCalendarOpen(false);
  }, [selectedDay]);
  const dueRef = useRef(new Set());
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return undefined;
    function checkDue() {
      if (!settingsRef.current.notificationsOn || window.Notification.permission !== 'granted') return;
      const due = meetingDueNotifications(meetings, Date.now(), [...dueRef.current]);
      for (const item of due) {
        dueRef.current.add(item.id);
        try {
          const notification = new window.Notification(item.title || t('Meetings'), {
            body: t('Meeting is starting'), tag: `visionary-meeting-${item.id}`,
          });
          notification.onclick = () => { try { window.focus(); setHomeJoinError(''); setNotice(''); setPendingInvite(null); setParams({ meeting: item.id }); } catch { /* focus denied */ } notification.close(); };
        } catch { /* notification unavailable */ }
      }
    }
    checkDue();
    const timer = setInterval(checkDue, 30000);
    return () => clearInterval(timer);
  }, [meetings, t, setParams]);
  useEffect(() => {
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    if (!media?.addEventListener) return undefined;
    const onDeviceChange = () => { void refreshDevices(); };
    media.addEventListener('devicechange', onDeviceChange);
    return () => media.removeEventListener('devicechange', onDeviceChange);
  }, [refreshDevices]);
  useEffect(() => {
    if (mediaSnapshot?.status === 'active' || mediaSnapshot?.status === 'blocked') void refreshDevices();
  }, [mediaSnapshot?.status, refreshDevices]);
  useEffect(() => {
    if (!chimeRef.current) chimeRef.current = createMeetingChime();
    return () => { chimeRef.current?.close(); chimeRef.current = null; };
  }, []);

  callbacksRef.current = {
    onReaction: event => {
      const settingsNow = settingsRef.current;
      if (!event?.emoji || (!event.self && !settingsNow.reactionsEnabled)) return;
      const person = (meetingRef.current?.participants || []).find(row => row.uid === event.uid);
      const label = event.self ? t('You') : (person?.email?.split('@')[0] || t('Participant'));
      const id = event.id || `${createMeetingClientId()}-${Date.now()}`;
      const item = { id, emoji: event.emoji, label, at: Date.now() };
      setReactionFeed(current => [...current.slice(-(MAX_REACTIONS - 1)), item]);
      if (settingsNow.reactionSounds && !event.self) chimeRef.current?.play();
      const timeout = setTimeout(() => {
        setReactionFeed(current => current.filter(row => row.id !== id));
        reactionTimersRef.current.delete(id);
      }, 3400);
      reactionTimersRef.current.set(id, timeout);
    },
    onCaption: event => {
      if (!event?.text) return;
      const person = (meetingRef.current?.participants || []).find(row => row.uid === event.uid);
      const speaker = event.self ? t('You') : (person?.email?.split('@')[0] || t('Participant'));
      setCaptionLines(current => {
        const last = current[current.length - 1];
        const sameSpeakerInterim = last && last.speaker === speaker && !last.final;
        let next;
        if (!event.final) {
          next = sameSpeakerInterim ? [...current.slice(0, -1), { ...last, text: event.text, final: false }]
            : [...current, { id: createMeetingClientId(), speaker, text: event.text, final: false, at: Date.now() }];
        } else {
          next = sameSpeakerInterim ? [...current.slice(0, -1), { ...last, text: event.text, final: true, at: Date.now() }]
            : [...current.filter(line => line.speaker !== speaker), { id: createMeetingClientId(), speaker, text: event.text, final: true, at: Date.now() }];
        }
        return next.slice(-3);
      });
      if (captionClearTimerRef.current) clearTimeout(captionClearTimerRef.current);
      if (event.final) {
        captionClearTimerRef.current = setTimeout(() => setCaptionLines(current => current.filter(line => !line.final)), 12000);
      }
    },
    onControl: event => {
      if (event?.action === 'mute' || event?.action === 'mute-all') setNotice(t('The host muted your microphone.'));
    },
    onNotice: key => setNotice(t(key)),
    onEmptyCall: () => { void leaveMeetingRef.current?.({ auto: true }); },
  };

  async function submitJoinCode(event) {
    event.preventDefault();
    if (joinByCodeBusy) return;
    setHomeJoinError('');
    setNotice('');
    const parsed = parseMeetingInvite(joinCode);
    if (!parsed.valid) { setHomeJoinError(t('Enter a meeting code or invite link.')); return; }
    if (parsed.meetingId) {
      setJoinCode('');
      if (parsed.code && !findMeetingByCode(meetings, parsed.code)) {
        // Keep the code so an invited guest can join before details are visible.
        setParams({ meeting: parsed.meetingId, code: parsed.code });
      } else {
        setParams({ meeting: parsed.meetingId, ...(parsed.code ? { code: parsed.code } : {}) });
      }
      return;
    }
    setLookupBusy(true);
    setJoinByCodeBusy(true);
    try {
      let list = meetings;
      let features = serverFeatures;
      if (listQuery.isPending) {
        const refreshed = await listQuery.refetch();
        if (Array.isArray(refreshed.data?.meetings)) list = refreshed.data.meetings;
        if (refreshed.data?.features && typeof refreshed.data.features === 'object') features = refreshed.data.features;
      }
      let found = findMeetingByCode(list, parsed.code);
      const canLookup = Boolean(codeLookupAvailable || features?.codeLookup === true);
      if (!found && canLookup) {
        try {
          const looked = await manage.lookupMeeting(parsed.code);
          if (looked?.status === 'ended') { setHomeJoinError(t('This meeting has ended')); return; }
          if (looked?.meetingId) {
            setJoinCode('');
            setPendingInvite({ ...looked, code: parsed.code });
            setParams({ meeting: looked.meetingId, code: parsed.code });
            return;
          }
        } catch (cause) {
          if (cause?.status === 404) { setHomeJoinError(t('No meeting matches that code or link.')); return; }
          throw cause;
        }
      }
      if (!found) { setHomeJoinError(t('No meeting matches that code or link.')); return; }
      if (found.status === 'ended') { setHomeJoinError(t('This meeting has ended')); return; }
      setJoinCode('');
      setParams({ meeting: found.id, code: parsed.code });
    } catch (cause) {
      setHomeJoinError(cause?.message || t('No meeting matches that code or link.'));
    } finally { setLookupBusy(false); setJoinByCodeBusy(false); }
  }

  // Invite links opened with a code for a meeting not yet in the list: look the
  // code up so the prejoin screen can show the invite before joining.
  useEffect(() => {
    if (!activeId || !activeCode || pendingInvite || interrupted || detailQuery.error?.status !== 404) return undefined;
    if (detailQuery.isPending) return undefined;
    if (detailQuery.data) return undefined;
    if (meetings.some(row => row.id === activeId)) return undefined;
    if (!codeLookupAvailable) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const looked = await manage.lookupMeeting(activeCode);
        if (cancelled) return;
        if (looked?.meetingId === activeId) setPendingInvite({ ...looked, code: activeCode });
        else setInviteLookupFailed(true);
      } catch {
        if (!cancelled) setInviteLookupFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [activeId, activeCode, pendingInvite, interrupted, detailQuery.error?.status, detailQuery.isError, detailQuery.isPending, detailQuery.data, meetings, codeLookupAvailable, manage]);

  async function createForLater() {
    if (creating) return;
    setCreating('later');
    try {
      const created = await client.createMeeting({ title: t('New meeting'), scheduledAt: null, waitingRoom: false, inviteeEmails: [] });
      await refresh();
      setCreatedMeeting(created);
    } catch (cause) { setNotice(cause?.message || t('Meeting could not be created.')); }
    finally { setCreating(''); }
  }
  async function startInstantMeeting() {
    if (creating) return;
    setCreating('instant');
    try {
      const created = await client.createMeeting({ title: t('New meeting'), scheduledAt: null, waitingRoom: false, inviteeEmails: [] });
      const joinedMeeting = await client.joinMeeting(created.id, created.joinCode);
      if (joinedMeeting?.id) queryClient.setQueryData(['apps-meetings', account?.id, ctx?.workspaceId, 'detail', created.id], joinedMeeting);
      void queryClient.invalidateQueries({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'list'], refetchType: 'none' });
      setNotice('');
      initialMediaPrefsRef.current = null;
      setParams({ meeting: created.id });
    } catch (cause) { setNotice(cause?.message || t('Could not join this meeting.')); }
    finally { setCreating(''); }
  }
  function openSchedule() { setScheduleError(''); setScheduleOpen(true); }
  async function createScheduledMeeting({ title, date, startTime, endTime, guests, waitingRoom }) {
    if (scheduleBusy) return;
    setScheduleError('');
    if (!title) { setScheduleError(t('Add a meeting title.')); return; }
    const startsAt = new Date(`${date}T${startTime}:00`);
    const endsAt = new Date(`${date}T${endTime}:00`);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) {
      setScheduleError(t('Choose a valid start and end time.')); return;
    }
    const inviteeEmails = guests.split(/[\s,;]+/).map(value => value.trim().toLowerCase()).filter(Boolean);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    setScheduleBusy(true);
    try {
      const created = await client.createMeeting({
        title, scheduledAt: startsAt.toISOString(), waitingRoom: Boolean(waitingRoom), inviteeEmails,
        calendarEvent: {
          title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(),
          timezone: meetingTimeZone(locale) || 'UTC', description: '', location: '',
          attendeeEmails: inviteeEmails, allDay: false, origin,
        },
      });
      await refresh();
      setSelectedDay(date);
      setScheduleOpen(false);
      setCreatedMeeting(created);
    } catch (cause) { setScheduleError(cause?.message || t('Meeting could not be created.')); }
    finally { setScheduleBusy(false); }
  }
  async function confirmDeleteMeeting() {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await manage.deleteMeeting(deleteTarget.id);
      if (activeIdRef.current === deleteTarget.id) setParams({});
      setDeleteTarget(null);
      setNotice(t('Meeting deleted'));
      await refresh();
    } catch (cause) { setNotice(cause?.message || t('Meeting could not be deleted.')); }
    finally { setDeleteBusy(false); }
  }
  // Mutations already return an authorized room snapshot. Cancel any older
  // read so it cannot overwrite an admission, hand change or moderation action.
  async function updateRoom(result) {
    if (!activeId || activeIdRef.current !== activeId) return;
    if (result?.id !== activeId || !Array.isArray(result.participants)) {
      await detailQuery.refetch();
      return;
    }
    await queryClient.cancelQueries({ queryKey: detailKey, exact: true });
    if (activeIdRef.current === activeId) queryClient.setQueryData(detailKey, result);
  }
  async function joinMeeting() {
    const target = meeting || prejoinMeeting;
    if (!target || joinBusy) return;
    setJoinBusy(true); setJoinError(''); setNotice('');
    try {
      const code = activeCode || target.joinCode;
      const result = await client.joinMeeting(target.id, code);
      if (activeIdRef.current !== target.id) return;
      await updateRoom(result);
      if (pendingInvite) setPendingInvite(null);
    } catch (cause) {
      if (activeIdRef.current === target.id) {
        initialMediaPrefsRef.current = null;
        setJoinError(cause?.message || t('Could not join this meeting.'));
      }
    }
    finally { setJoinBusy(false); }
  }
  async function admit(uid) {
    if (!meeting || admitBusy) return;
    setAdmitBusy(uid);
    try { const result = await client.admitMeetingParticipant(meeting.id, uid); await updateRoom(result); }
    catch (cause) { setNotice(cause?.message || t('Participant could not be admitted.')); }
    finally { setAdmitBusy(''); }
  }
  async function admitAllWaiting() {
    if (!meeting || admitBusy || !waiting.length) return;
    setAdmitBusy('all');
    try {
      for (const person of waiting) {
        const result = await client.admitMeetingParticipant(meeting.id, person.uid);
        await updateRoom(result);
      }
    } catch (cause) { setNotice(cause?.message || t('Participant could not be admitted.')); }
    finally { setAdmitBusy(''); }
  }
  async function denyParticipant(uid) {
    if (!meeting || denyBusy || !capabilities.denyParticipant) return;
    setDenyBusy(uid);
    try { const result = await manage.denyParticipant(meeting.id, uid); await updateRoom(result); setNotice(t('Join request denied')); }
    catch (cause) { setNotice(cause?.message || t('Participant could not be denied.')); }
    finally { setDenyBusy(''); }
  }
  async function removeParticipant(uid) {
    if (!meeting || removeBusy || !capabilities.removeParticipant) return;
    setRemoveBusy(uid);
    try { const result = await manage.removeParticipant(meeting.id, uid); await updateRoom(result); setNotice(t('Participant removed from the call')); }
    catch (cause) { setNotice(cause?.message || t('Participant could not be removed.')); }
    finally { setRemoveBusy(''); }
  }
  async function lowerParticipantHand(uid) {
    if (!meeting || lowerBusy) return;
    setLowerBusy(uid);
    try {
      let result;
      if (uid === account?.id) result = await client.setMeetingHand(meeting.id, false);
      else if (capabilities.hostLowerHand) result = await manage.lowerHand(meeting.id, uid);
      if (result) await updateRoom(result);
    } catch (cause) { setNotice(cause?.message || t('Hand raise could not be updated.')); }
    finally { setLowerBusy(''); }
  }
  async function muteParticipant(uid) {
    if (!meeting || muteBusy) return;
    setMuteBusy(uid);
    try {
      const sent = await mediaSessionRef.current?.sendControl('mute', uid);
      if (sent) setNotice(t('Mute request sent'));
    } finally { setMuteBusy(''); }
  }
  async function muteEveryone() {
    if (!meeting || muteAllBusy) return;
    setMuteAllBusy(true);
    try {
      const sent = await mediaSessionRef.current?.sendControl('mute-all');
      if (sent) setNotice(t('Mute request sent'));
    } finally { setMuteAllBusy(false); }
  }
  async function changeMeetingAccess(value) {
    if (!meeting || accessBusy || !capabilities.meetingUpdate) return;
    setAccessBusy(true);
    try {
      const result = await manage.updateMeeting(meeting.id, { waitingRoom: value === 'trusted' });
      await updateRoom(result);
      setNotice(t('Meeting access updated'));
    } catch (cause) { setNotice(cause?.message || t('Meeting could not be updated.')); }
    finally { setAccessBusy(false); }
  }
  async function addPeople(emails) {
    if (!meeting || inviteBusy || !capabilities.addParticipants) return;
    setInviteError('');
    if (!emails.length) { setInviteError(t('Add at least one email address.')); return; }
    setInviteBusy(true);
    try {
      const result = await manage.addParticipants(meeting.id, emails);
      await updateRoom(result);
      setInviteOpen(false);
      setNotice(t('People added'));
    } catch (cause) { setInviteError(cause?.message || t('People could not be added.')); }
    finally { setInviteBusy(false); }
  }
  function disconnectHere(reason = 'device', error = null) {
    mediaSessionRef.current?.stop({ notify: false });
    initialMediaPrefsRef.current = null;
    setLeaveOpen(false);
    setPanel(null);
    setIssue({ meetingId: activeId, reason, status: error?.status, retryAt: meetingRetryAt(error) });
  }

  async function finishMeeting(action, options = {}) {
    const target = exitTarget;
    const ending = action === 'end';
    if (!target || leaveBusy || endBusy || (ending && !target.host)) return;
    const busy = ending ? setEndBusy : setLeaveBusy;
    busy(true);
    setNotice('');
    // Release capture synchronously, including when offline. Never queue an
    // end-for-all operation for automatic replay after connectivity returns.
    mediaSessionRef.current?.stop({ notify: false });
    try {
      if (globalThis.navigator?.onLine === false) { disconnectHere(action); return; }
      if (ending) await client.endMeeting(target.id);
      else await client.leaveMeeting(target.id);
      if (activeIdRef.current !== target.id) return;
      queryClient.removeQueries({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'detail', target.id], exact: true });
      void queryClient.invalidateQueries({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'list'], refetchType: 'none' });
      setLeaveOpen(false);
      setPanel(null);
      setPendingInvite(null);
      setParams({});
      if (ending) setNotice(t('Meeting ended'));
      else if (options.auto) setNotice(t('You left the empty call.'));
    } catch (cause) {
      if (activeIdRef.current === target.id) disconnectHere(action, cause);
    } finally { busy(false); }
  }

  function leaveMeeting(options) { return finishMeeting('leave', options); }
  function endMeeting() { return finishMeeting('end'); }
  const leaveMeetingRef = useRef(null);
  leaveMeetingRef.current = leaveMeeting;
  async function copyCode() {
    if (!meeting) return;
    try { await navigator.clipboard.writeText(meeting.joinCode); setNotice(t('Meeting code copied')); }
    catch { setNotice(meeting.joinCode); }
  }
  async function copyJoiningInfo(target = meeting) {
    const text = joiningInfoFor(target);
    if (!text) return;
    try { await navigator.clipboard.writeText(text); setNotice(t('Invite copied')); }
    catch { setNotice(text); }
  }
  async function sendChat(event) {
    event.preventDefault();
    if (!canParticipate || !capabilities.chat || chatSending || !chatDraft.trim()) return;
    setChatSending(true); setChatError('');
    try {
      const sent = await client.sendMeetingMessage(meeting.id, chatDraft.trim());
      if (activeIdRef.current !== meeting.id) return;
      setChatDraft('');
      if (sent?.meetingId === activeId && sent.id) {
        queryClient.setQueryData(detailKey, row => row?.id === activeId ? {
          ...row, messages: [...(row.messages || []).filter(msg => msg.id !== sent.id), sent].slice(-100),
        } : row);
      } else await detailQuery.refetch();
    }
    catch (cause) { setChatError(cause?.message || t('Message could not be sent.')); }
    finally { setChatSending(false); }
  }
  async function toggleHand() {
    if (!canToggleHand || handBusy) return;
    setHandBusy(true);
    try { const result = await client.setMeetingHand(meeting.id, !self.handRaised); await updateRoom(result); }
    catch (cause) { setNotice(cause?.message || t('Hand raise could not be updated.')); }
    finally { setHandBusy(false); }
  }
  function dismissNotificationPrompt() {
    setNotificationPrompt(false);
    cacheMeetingNotificationDismissed();
  }
  async function requestNotificationPermission() {
    let permission = notificationPermission;
    try {
      if (typeof window !== 'undefined' && 'Notification' in window && typeof window.Notification.requestPermission === 'function') {
        permission = await window.Notification.requestPermission();
      }
    } catch { /* permission API unavailable */ }
    setNotificationPermission(permission);
    return permission;
  }
  async function allowNotifications() {
    await requestNotificationPermission();
    dismissNotificationPrompt();
  }
  async function enableNotificationsFromSettings() {
    const permission = await requestNotificationPermission();
    if (permission === 'denied') setNotice(t('Desktop notifications are blocked in this browser.'));
  }
  function registerVideo(uid, element) {
    if (element) videoElementsRef.current.set(uid, element);
    else videoElementsRef.current.delete(uid);
  }
  function testSpeaker() {
    if (!chimeRef.current) chimeRef.current = createMeetingChime();
    chimeRef.current.play();
  }

  // Media handlers.
  function toggleMic() { void mediaSessionRef.current?.toggleMic(); }
  function toggleCamera() { void mediaSessionRef.current?.toggleCamera(); }
  function toggleCaptions() {
    const next = !(mediaSnapshotRef.current?.captionsOn ?? settingsRef.current.captionsOn);
    handleCaptionsChange(next);
  }
  function handleCaptionsChange(enabled, language) {
    const lang = language || settingsRef.current.captionsLanguage;
    updateSettings({ captionsOn: Boolean(enabled), captionsLanguage: lang });
    if (enabled) {
      if (!meetingSpeechSupported()) {
        setNotice(t('Captions aren\'t available in this browser.'));
        updateSettings({ captionsOn: false });
        return;
      }
      const started = mediaSessionRef.current?.setCaptions(true, lang);
      if (started === false) updateSettings({ captionsOn: false });
      if (mediaSessionRef.current) setCaptionLines([]);
    } else {
      mediaSessionRef.current?.setCaptions(false, lang);
      setCaptionLines([]);
    }
  }
  function handleCaptionsLanguage(language) {
    updateSettings({ captionsLanguage: language });
    if (mediaSnapshotRef.current?.captionsOn) mediaSessionRef.current?.setCaptions(true, language);
  }
  function togglePresenting() {
    const session = mediaSessionRef.current;
    if (!session || !mediaAvailable) return;
    if (mediaSnapshotRef.current?.sharing) void session.stopScreenShare();
    else void session.startScreenShare('monitor');
  }
  function startPresenting(surface) { void mediaSessionRef.current?.startScreenShare(surface); }
  function sendReaction(emoji) {
    if (!isMeetingReaction(emoji)) return;
    callbacksRef.current.onReaction({ emoji, self: true, uid: accountRef.current?.id, id: `${createMeetingClientId()}-${Date.now()}` });
    void mediaSessionRef.current?.sendReaction(emoji);
  }
  function togglePin(uid) { setPinnedUid(current => current === uid ? '' : uid); }
  function announceSpeaker() {
    const current = mediaSnapshotRef.current;
    const speaking = [];
    if (current?.selfSpeaking) speaking.push(t('You'));
    for (const remote of current?.remotes || []) {
      if (remote.presence?.speaking) {
        const person = (meetingRef.current?.participants || []).find(row => row.uid === remote.uid);
        speaking.push(person?.email || t('Participant'));
      }
    }
    setNotice(speaking.length ? t('{name} is speaking', { name: speaking[0] }) : t('No one is speaking'));
  }
  function announceRoom() {
    const target = meetingRef.current;
    if (!target) return;
    setNotice(`${target.title} · ${t('Code')}: ${target.joinCode || ''} · ${presentRef.current.length} ${t('People')}`);
  }
  async function openPictureInPicture() {
    const entries = [...videoElementsRef.current.values()];
    const activeUid = speakingUids.find(uid => videoElementsRef.current.has(uid)) || [...videoElementsRef.current.keys()][0];
    const element = (activeUid && videoElementsRef.current.get(activeUid)) || entries[0];
    if (!element || typeof element.requestPictureInPicture !== 'function') {
      setNotice(t('Picture-in-picture isn\'t available right now.'));
      return;
    }
    try { await element.requestPictureInPicture(); }
    catch { setNotice(t('Picture-in-picture isn\'t available right now.')); }
  }
  function adjustTiles(delta) {
    setSettings(current => normalizeMeetingSettings({ ...current, maxTiles: current.maxTiles + delta }));
  }
  async function setPushToTalkActive(active) {
    const session = mediaSessionRef.current;
    if (!session) return;
    if (active) {
      if (!mediaSnapshotRef.current?.micOn) await session.setMicEnabled(true);
    } else if (settingsRef.current.pushToTalk) {
      await session.setMicEnabled(false);
    }
  }
  function switchAudioInput(deviceId) {
    updateSettings({ microphoneId: deviceId });
    void mediaSessionRef.current?.switchDevice('audioinput', deviceId);
  }
  function switchCamera(deviceId) {
    updateSettings({ cameraId: deviceId });
    void mediaSessionRef.current?.switchDevice('videoinput', deviceId);
  }
  function changeResolution(value) {
    updateSettings({ sendResolution: value });
    void mediaSessionRef.current?.setResolution(value);
  }
  async function switchCameraFacing() {
    // Cycle through available video inputs when the browser exposes more than one.
    const inputs = devices.videoInputs || [];
    if (inputs.length < 2) { setNotice(t('No other camera was found.')); return; }
    const index = inputs.findIndex(device => device.deviceId === settingsRef.current.cameraId);
    const next = inputs[(index + 1) % inputs.length];
    switchCamera(next.deviceId);
  }

  // Reaction picker outside click and Escape.
  useEffect(() => {
    if (!reactionPickerOpen) return undefined;
    function onKeyDown(event) { if (event.key === 'Escape') setReactionPickerOpen(false); }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reactionPickerOpen]);

  // Create/destroy the real media mesh when a joined participant enters the
  // call. Settings are captured once per entry; later changes use session APIs.
  useEffect(() => {
    if (!isCall || !meeting?.id || !account?.id || !mediaAvailable || typeof globalThis.MediaStream !== 'function') {
      mediaSessionRef.current = null;
      setMediaSnapshot(null);
      return undefined;
    }
    const currentSettings = settingsRef.current;
    // An earlier room, refresh or reconnect must not reactivate capture.
    const prefs = initialMediaPrefsRef.current?.meetingId === meeting.id
      ? initialMediaPrefsRef.current : { micOn: false, cameraOn: false, present: false };
    initialMediaPrefsRef.current = null;
    const session = new MeetingMediaSession({
      meeting: { id: meeting.id },
      uid: account.id,
      email: contact,
      clientId: createMeetingClientId(),
      settings: currentSettings,
      initialMicOn: prefs.micOn,
      initialCameraOn: prefs.cameraOn,
      iceServers: mediaCapabilities.iceServers,
      createSignalTransport: clientId => createMeetingSignalTransport({
        getAccountId: () => accountRef.current?.id, workspaceId: workspaceRef.current, meetingId: meeting.id, clientId,
      }),
      onChange: snapshot => {
        setMediaSnapshot(snapshot);
        if (snapshot?.status === 'active' || snapshot?.status === 'blocked') void refreshDevices();
      },
      onReaction: event => callbacksRef.current.onReaction?.(event),
      onCaption: event => callbacksRef.current.onCaption?.(event),
      onControl: event => callbacksRef.current.onControl?.(event),
      onNotice: key => callbacksRef.current.onNotice?.(key),
      onEmptyCall: () => callbacksRef.current.onEmptyCall?.(),
      onDisconnected: error => {
        if (mediaSessionRef.current !== session) return;
        disconnectHere('signal', error);
        if (error?.status === 409) void detailQuery.refetch();
      },
    });
    mediaSessionRef.current = session;
    setMediaSnapshot(session.snapshot);
    void session.start().then(() => {
      if (prefs.present && !session.stopped) void session.startScreenShare('monitor');
    });
    return () => {
      session.stop({ notify: !computer });
      if (mediaSessionRef.current === session) mediaSessionRef.current = null;
      setMediaSnapshot(null);
    };
    // Session lifetime is tied to the call identity, not to each polled detail.
  }, [isCall, meeting?.id, account?.id, mediaAvailable, computer]);

  function handleJoinFromPrejoin(prefs) {
    initialMediaPrefsRef.current = { meetingId: activeId, micOn: Boolean(prefs?.micOn), cameraOn: Boolean(prefs?.cameraOn), present: Boolean(prefs?.present) };
    void joinMeeting();
  }

  const dialogOpen = Boolean(settingsOpen || shortcutsOpen || leaveOpen || createdMeeting || chatMeeting || scheduleOpen || deleteTarget || layoutOpen || inviteOpen);
  const shortcutState = useRef({});
  shortcutState.current = {
    inCall: isCall, dialogOpen, canToggleHand, toggleHand, setShortcutsOpen, togglePanel, openSettings,
    toggleMic, toggleCamera, toggleCaptions, togglePresenting, adjustTiles, setSelfMinimized, announceSpeaker, announceRoom,
    openPictureInPicture, pushToTalk: Boolean(settings.pushToTalk),
  };
  useEffect(() => {
    function onKeyDown(event) {
      const target = event.target;
      const editing = Boolean(target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)));
      const state = shortcutState.current;
      const action = meetingShortcut(event, {
        editing, dialogOpen: state.dialogOpen, inCall: state.inCall, pushToTalk: state.pushToTalk,
      });
      if (!action) return;
      if (action === 'shortcuts') { event.preventDefault(); state.setShortcutsOpen(true); return; }
      if (action === 'chat') { event.preventDefault(); state.togglePanel('chat'); return; }
      if (action === 'people') { event.preventDefault(); state.togglePanel('people'); return; }
      if (action === 'reactionAnnouncements') { event.preventDefault(); state.openSettings('call', 'reactions'); return; }
      if (action === 'microphone') { event.preventDefault(); state.toggleMic(); return; }
      if (action === 'camera') { event.preventDefault(); state.toggleCamera(); return; }
      if (action === 'captions') { event.preventDefault(); state.toggleCaptions(); return; }
      if (action === 'present') { event.preventDefault(); state.togglePresenting(); return; }
      if (action === 'pip') { event.preventDefault(); void state.openPictureInPicture(); return; }
      if (action === 'moreTiles') { event.preventDefault(); state.adjustTiles(1); return; }
      if (action === 'fewerTiles') { event.preventDefault(); state.adjustTiles(-1); return; }
      if (action === 'selfVideo') { event.preventDefault(); state.setSelfMinimized(current => !current); return; }
      if (action === 'announceSpeaker') { event.preventDefault(); state.announceSpeaker(); return; }
      if (action === 'announceRoom') { event.preventDefault(); state.announceRoom(); return; }
      if (action === 'pushToTalk') {
        event.preventDefault();
        if (!spaceHeldRef.current) { spaceHeldRef.current = true; void setPushToTalkActive(true); }
        return;
      }
      if (action === 'hand') {
        if (!state.canToggleHand) return;
        event.preventDefault();
        void state.toggleHand();
      }
    }
    function onKeyUp(event) {
      if (event.key === ' ' && spaceHeldRef.current) {
        spaceHeldRef.current = false;
        void setPushToTalkActive(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    function releaseTalk() {
      if (!spaceHeldRef.current) return;
      spaceHeldRef.current = false;
      void setPushToTalkActive(false);
    }
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseTalk);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseTalk);
    };
  }, []);

  // Clean up transient reaction/caption timers when the page unmounts.
  useEffect(() => () => {
    for (const timer of reactionTimersRef.current.values()) clearTimeout(timer);
    reactionTimersRef.current.clear();
    if (captionClearTimerRef.current) clearTimeout(captionClearTimerRef.current);
  }, []);

  const activeJoiningInfo = joiningInfoDisplayFor(meeting);
  const createdJoiningInfo = joiningInfoDisplayFor(createdMeeting);
  const createdEventId = createdMeeting?.event?.id || createdMeeting?.eventId || '';
  const createdEventStart = createdMeeting?.event?.startsAt || createdMeeting?.scheduledAt || '';
  const createdCalendarHref = meetingCalendarLink(createdEventId || createdMeeting?.id, createdEventStart);
  const homeError = homeJoinError;
  const listedScheduled = selectedDay === todayKey ? [...sections.scheduled, ...sections.unscheduled] : sections.scheduled;
  const settingsMediaForPanel = mediaSnapshot || null;
  const panelMediaAvailable = Boolean(mediaAvailable || (pendingInvite && (codeLookupAvailable || serverMediaMesh)));
  const previewMeetingCapabilities = meeting
    ? capabilities
    : {
      media: panelMediaAvailable, signaling: panelMediaAvailable,
      reactions: panelMediaAvailable && serverFeatures.reactions === true,
      captions: panelMediaAvailable && serverFeatures.captions === true,
      meetingUpdate: false, meetingDelete: false, codeLookup: codeLookupAvailable, addParticipants: false,
      denyParticipant: false, removeParticipant: false, hostLowerHand: false, hostMute: false,
    };

  return <div className={`v-page v-apps-page v-meetings-page${isCall ? ' is-call' : ''}`} lang={locale} data-meet-view={rootMode} data-meet-theme={isCall ? 'dark' : resolvedTheme}>
    {!activeId && <>
      <MeetTopbar t={t} joinCode={joinCode} onJoinCodeChange={value => { setJoinCode(value); if (homeJoinError) setHomeJoinError(''); }}
        onSubmitJoin={submitJoinCode} joinBusy={joinBusy} joinByCodeBusy={joinByCodeBusy || lookupBusy} newBusy={Boolean(creating)}
        onCreateForLater={createForLater} onStartInstant={startInstantMeeting} onScheduleCalendar={openSchedule}
        onOpenSettings={openSettings} />
      <div className="meet-page-body">
        <MeetRail t={t} active={callsView ? 'calls' : 'meetings'} showMeetings={showMeetings} showCalls={showCalls} />
        {callsView ? <div className="meet-calls-view">
          <span className="meet-calls-icon" aria-hidden="true"><Phone size={30} strokeWidth={1.6} /></span>
          <h1>{t('Calls')}</h1>
          <p>{t('Calls aren\'t available on this server.')}</p>
          <p className="meet-calls-detail">{t('Calling needs a configured calling service.')}</p>
        </div> : <div className="meet-home-main">
          <div className="meet-schedule-wrap">
            <ScheduleHeader t={t} locale={locale} selectedDay={selectedDay} todayKey={todayKey}
              onSelectDay={setSelectedDay} onShiftWeek={direction => setSelectedDay(current => shiftWeekKey(current, direction))}
              calendarOpen={calendarOpen} onToggleCalendar={() => setCalendarOpen(value => !value)} onCloseCalendar={() => setCalendarOpen(false)} datePopoverRef={datePopoverRef} />
            {homeError && <p className="meet-home-error" role="alert">{homeError}</p>}
            {listQuery.isPending && !meetings.length ? <div className="meet-schedule-state" role="status"><p>{t('Loading…')}</p></div>
              : listQuery.isError ? <div className="meet-schedule-state"><h2>{t('Meetings could not be loaded.')}</h2><ProductAction variant="primary" onClick={() => listQuery.refetch()}>{t('Try again')}</ProductAction></div>
                : listedScheduled.length === 0 && sections.past.length === 0 ? <section className="meet-empty" aria-labelledby="meet-empty-title">
                  <MeetEmptyIllustration />
                  <h2 id="meet-empty-title">{selectedDay === todayKey ? t('No meetings scheduled for today') : t('No meetings scheduled for this day')}</h2>
                  <p>{t('Choose New to schedule a meeting or create a link.')}</p>
                </section> : <div className="meet-schedule-body">
                  {listedScheduled.length > 0 && <section className="meet-day-section" aria-labelledby="meet-scheduled-title">
                    <h2 id="meet-scheduled-title" className="meet-section-title">{t('Scheduled')}</h2>
                    <ul className="meet-meeting-list">
                      {listedScheduled.map(item => <li key={item.id}>
                        <MeetingRow meeting={item} t={t} locale={locale} onOpen={openMeeting}
                          onCopy={target => void copyJoiningInfo(target)}
                          onDelete={setDeleteTarget} canDelete={Boolean(item.host && item.features?.meetingDelete)}
                          deleting={deleteBusy && deleteTarget?.id === item.id} />
                      </li>)}
                    </ul>
                  </section>}
                  {sections.past.length > 0 && <section className="meet-past" aria-labelledby="meet-past-title">
                    <div className="meet-past-head">
                      <h2 id="meet-past-title" className="meet-past-title">{t('Past')}</h2>
                      <button type="button" className="meet-past-toggle" aria-expanded={pastOpen} onClick={() => setPastOpen(value => !value)}>{pastOpen ? t('Show less') : t('Show more')}</button>
                    </div>
                    {pastOpen && <ul className="meet-meeting-list">
                      {sections.past.map(item => <li key={item.id}>
                        <MeetingRow meeting={item} t={t} locale={locale} onOpen={openMeeting}
                          onCopy={target => void copyJoiningInfo(target)}
                          onDelete={setDeleteTarget} canDelete={Boolean(item.host && item.features?.meetingDelete)}
                          deleting={deleteBusy && deleteTarget?.id === item.id} />
                      </li>)}
                    </ul>}
                  </section>}
                </div>}
          </div>
          {notificationPrompt && rootMode === 'home' && <NotificationPrompt t={t} onDismiss={dismissNotificationPrompt} onAllow={() => void allowNotifications()} />}
        </div>}
      </div>
    </>}

    {activeId && rootMode === 'loading' && <MeetingLoadingScreen t={t} />}
    {activeId && rootMode === 'error' && <MeetingRecovery t={t}
      target={exitTarget} issue={interrupted ? issue.reason : null} retryAt={retryAt}
      busy={leaveBusy || endBusy || detailQuery.isFetching} onHome={showMeetings}
      onLeave={() => void leaveMeeting()} onEnd={() => void endMeeting()}
      onRetry={async () => {
        setInviteLookupFailed(false);
        const result = await detailQuery.refetch();
        if (result.isSuccess) setIssue(null);
      }} />}
    {activeId && rootMode === 'ended' && <EndedScreen t={t} onHome={showMeetings} />}
    {activeId && rootMode === 'waiting' && meeting && <WaitingScreen t={t} user={user} onLeave={() => void leaveMeeting()} leaveBusy={leaveBusy} />}
    {activeId && rootMode === 'denied' && meeting && <BlockedAccessScreen t={t} title={t('Your request to join was denied.')}
      message={t('Ask the host to admit you again.')} actionLabel={t('Ask to join again')} busy={joinBusy} onAction={() => void joinMeeting()} />}
    {activeId && rootMode === 'removed' && meeting && <BlockedAccessScreen t={t} title={t('You were removed from the meeting.')}
      message={t('You can ask to rejoin if the host allows it.')} actionLabel={t('Rejoin')} busy={joinBusy} onAction={() => void joinMeeting()} />}
    {activeId && rootMode === 'prejoin' && prejoinMeeting && <PrejoinLobby key={activeId} t={t} locale={locale} meeting={prejoinMeeting} user={user}
      accountId={account?.id} mediaCapabilities={pendingInvite ? { available: Boolean(codeLookupAvailable || serverMediaMesh), turn: false, iceServers: [], reason: '' } : mediaCapabilities}
      settings={settings} onUpdateSettings={updateSettings} devices={devices} refreshDevices={refreshDevices}
      onJoin={handleJoinFromPrejoin} joinBusy={joinBusy} joinError={joinError} onOpenSettings={openSettings} />}

    {activeId && meeting && !detailQuery.isError && isCall && <div className="meet-call" aria-label={meeting.title}>
      <div className="meeting-live-body meet-call-main">
        <section className="meet-call-stage" aria-label={t('Participants')}>
          <CallStage
            t={t} locale={locale} accountId={account?.id} present={present} mediaAvailable={mediaAvailable}
            mediaSnapshot={mediaSnapshot} settings={settings} capabilities={capabilities} pinnedUid={pinnedUid}
            onTogglePin={togglePin} speakingUids={speakingUids} remoteByUid={remoteByUid} reactionFeed={reactionFeed}
            captionLines={captionLines} page={tilePage} onPage={setTilePage} registerVideo={registerVideo}
            selfMinimized={selfMinimized} onToggleSelfMinimized={() => setSelfMinimized(value => !value)}
            panelOpen={Boolean(panel)} />
        </section>
        {panel === 'details' && <MeetingDetailsPanel t={t} meeting={meeting} joiningInfo={activeJoiningInfo}
          onCopyJoiningInfo={() => void copyJoiningInfo(meeting)} onClose={() => setPanel(null)}
          capabilities={capabilities} mediaAvailable={mediaAvailable} />}
        {panel === 'people' && <PeoplePanel t={t} locale={locale} accountId={account?.id} selfName={selfName}
          host={Boolean(meeting.host)} present={present} waiting={waiting} raisedHands={raisedHands}
          admitBusy={admitBusy} denyBusy={denyBusy} removeBusy={removeBusy} muteBusy={muteBusy} lowerBusy={lowerBusy}
          onAdmit={uid => void admit(uid)} onAdmitAll={() => void admitAllWaiting()} onDeny={uid => void denyParticipant(uid)}
          onRemove={uid => void removeParticipant(uid)} onMute={uid => void muteParticipant(uid)}
          onLowerHand={uid => void lowerParticipantHand(uid)} onAddPeople={() => { setInviteError(''); setInviteOpen(true); }}
          onTogglePin={togglePin} pinnedUid={pinnedUid} onClose={() => setPanel(null)} capabilities={capabilities}
          presenceByUid={presenceByUid} selfMicOn={Boolean(mediaSnapshot?.micOn)}
          search={peopleSearch} onSearchChange={setPeopleSearch} />}
        {panel === 'chat' && <ChatPanel t={t} locale={locale} accountId={account?.id} messages={chatMessages}
          canParticipate={canParticipate} capabilities={capabilities} chatDraft={chatDraft} onChatDraft={setChatDraft}
          chatSending={chatSending} chatError={chatError} onSend={sendChat} onClose={() => setPanel(null)} />}
        {panel === 'host' && meeting.host && <HostControlsPanel t={t} meeting={meeting} capabilities={capabilities}
          accessBusy={accessBusy} muteAllBusy={muteAllBusy} onAccessChange={value => void changeMeetingAccess(value)}
          onMuteAll={() => void muteEveryone()} onClose={() => setPanel(null)} mediaAvailable={mediaAvailable}
          signalMode={mediaSnapshot?.signalMode || 'none'} />}
      </div>
      <div className="meet-call-bar" role="toolbar" aria-label={t('Meeting controls')}>
        <div className="meet-bar-left">
          <button type="button" className="meet-bar-code" onClick={() => void copyCode()} title={t('Copy code')} aria-label={`${t('Copy code')}: ${meeting.joinCode}`}>{meeting.joinCode}</button>
        </div>
        <div className="meet-bar-center">
          {mediaAvailable ? <button type="button" className={`meet-call-control${mediaSnapshot?.micOn ? '' : ' is-off'}`}
            onClick={toggleMic} aria-label={mediaSnapshot?.micOn ? t('Mute microphone') : t('Unmute microphone')}
            aria-pressed={!mediaSnapshot?.micOn} title={mediaSnapshot?.micOn ? t('Mute microphone') : t('Unmute microphone')}
            aria-keyshortcuts="Control+D Meta+D">
            {mediaSnapshot?.micOn ? <Mic size={20} aria-hidden="true" /> : <MicOff size={20} aria-hidden="true" />}
          </button> : <button type="button" className="meet-call-control" disabled aria-label={t('Microphone')}
            aria-description={t('This workspace has no calling service. You can still use meeting chat.')}
            title={`${t('Microphone')} — ${t('This workspace has no calling service. You can still use meeting chat.')}`}><MicOff size={20} aria-hidden="true" /></button>}
          {mediaAvailable ? <button type="button" className={`meet-call-control${mediaSnapshot?.cameraOn ? '' : ' is-off'}`}
            onClick={toggleCamera} aria-label={mediaSnapshot?.cameraOn ? t('Turn off camera') : t('Turn on camera')}
            aria-pressed={!mediaSnapshot?.cameraOn} title={mediaSnapshot?.cameraOn ? t('Turn off camera') : t('Turn on camera')}
            aria-keyshortcuts="Control+E Meta+E">
            {mediaSnapshot?.cameraOn ? <Video size={20} aria-hidden="true" /> : <VideoOff size={20} aria-hidden="true" />}
          </button> : <button type="button" className="meet-call-control" disabled aria-label={t('Camera')}
            aria-description={t('This workspace has no calling service. You can still use meeting chat.')}
            title={`${t('Camera')} — ${t('This workspace has no calling service. You can still use meeting chat.')}`}><VideoOff size={20} aria-hidden="true" /></button>}
          <button type="button" className={`meet-call-control${(mediaSnapshot?.captionsOn ?? settings.captionsOn) ? ' is-active' : ''}`}
            onClick={toggleCaptions} disabled={!capabilities.captions}
            aria-label={t('Captions')} aria-pressed={Boolean(mediaSnapshot?.captionsOn ?? settings.captionsOn)}
            aria-description={!capabilities.captions ? t('Captions aren\'t available on this server.') : undefined}
            title={`${t('Captions')}${!capabilities.captions ? ` — ${t('Captions aren\'t available on this server.')}` : ''}`}
            aria-keyshortcuts="c"><Captions size={20} aria-hidden="true" /></button>
          <div className="meet-reaction-wrap">
            <button type="button" className={`meet-call-control${reactionPickerOpen ? ' is-active' : ''}`}
              onClick={() => setReactionPickerOpen(value => !value)}
              disabled={!capabilities.reactions || mediaSnapshot?.signalMode === 'unavailable'}
              aria-label={t('Send a reaction')} aria-haspopup="dialog" aria-expanded={reactionPickerOpen}
              aria-description={!capabilities.reactions ? t('Reactions aren\'t available on this server.') : undefined}
              title={`${t('Send a reaction')}${!capabilities.reactions ? ` — ${t('Reactions aren\'t available on this server.')}` : ''}`}>
              <Smile size={20} aria-hidden="true" />
            </button>
            {reactionPickerOpen && <div className="meet-reaction-picker" role="dialog" aria-label={t('Reactions')}>
              {MEETING_REACTIONS.map(reaction => <button key={reaction.emoji} type="button" className="meet-reaction-btn"
                onClick={() => sendReaction(reaction.emoji)} aria-label={t(reaction.labelKey)} title={t(reaction.labelKey)}>
                <span aria-hidden="true">{reaction.emoji}</span>
              </button>)}
            </div>}
          </div>
          <button type="button" className="meet-call-control meeting-hand-control" onClick={() => void toggleHand()} disabled={handBusy || !canToggleHand}
            aria-label={self?.handRaised ? t('Lower hand') : t('Hand raise')} aria-pressed={Boolean(self?.handRaised)}
            aria-description={!canToggleHand ? t('Hand raise is unavailable in this room.') : undefined}
            aria-keyshortcuts="Control+Alt+H Meta+Alt+H" title={self?.handRaised ? t('Lower hand') : t('Hand raise')}><Hand size={20} aria-hidden="true" /></button>
          {mediaAvailable ? (mediaSnapshot?.sharing
            ? <button type="button" className="meet-call-control is-active" onClick={() => void mediaSessionRef.current?.stopScreenShare()}
              aria-label={t('Stop presenting')} aria-pressed="true" title={t('Stop presenting')}><ScreenShare size={20} aria-hidden="true" /></button>
            : <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="meet-call-control" aria-label={t('Present now')} title={t('Present now')} aria-keyshortcuts="Control+Alt+T Meta+Alt+T">
                  <ScreenShare size={20} aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" side="top" sideOffset={10} collisionPadding={12} className="meet-menu meet-menu-dark">
                <DropdownMenuLabel className="meet-menu-label">{t('Present now')}</DropdownMenuLabel>
                {MEETING_SCREEN_SHARE_TARGETS.map(target => <DropdownMenuItem key={target.value} className="meet-menu-item" onSelect={() => startPresenting(target.value)}>
                  <Monitor size={16} aria-hidden="true" /><span>{t(target.labelKey)}</span>
                </DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>)
            : <button type="button" className="meet-call-control" disabled aria-label={t('Present now')}
              aria-description={t('This workspace has no calling service. You can still use meeting chat.')}
              title={`${t('Present now')} — ${t('This workspace has no calling service. You can still use meeting chat.')}`}><ScreenShare size={20} aria-hidden="true" /></button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="meet-call-control" aria-label={t('More options')} title={t('More options')}><MoreVertical size={20} aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" side="top" sideOffset={10} collisionPadding={12} className="meet-menu meet-menu-dark meet-more-menu">
              <DropdownMenuItem className="meet-menu-item" onSelect={() => setLayoutOpen(true)}>
                <LayoutGrid size={17} aria-hidden="true" /><span>{t('Change layout')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="meet-menu-item" onSelect={() => { setReactionPickerOpen(false); openSettings('call', 'audio'); }}>
                <Settings size={17} aria-hidden="true" /><span>{t('Settings')}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" className="meet-leave-call" onClick={() => setLeaveOpen(true)} aria-label={t('Leave call')}><PhoneOff size={18} aria-hidden="true" /><span>{t('Leave call')}</span></button>
        </div>
        <div className="meet-bar-right">
          <button type="button" className={`meet-call-control${panel === 'details' ? ' is-active' : ''}`} aria-label={t('Meeting details')} aria-pressed={panel === 'details'} title={t('Meeting details')} onClick={() => togglePanel('details')}><Info size={20} aria-hidden="true" /></button>
          <button type="button" className={`meet-call-control${panel === 'people' ? ' is-active' : ''}`} aria-label={t('People')} aria-pressed={panel === 'people'} title={t('People')} onClick={() => togglePanel('people')}>
            <Users size={20} aria-hidden="true" />
            <span className="meet-control-count" aria-hidden="true">{present.length}</span>
          </button>
          <button type="button" className={`meet-call-control${panel === 'chat' ? ' is-active' : ''}`} aria-label={t('Chat')} aria-pressed={panel === 'chat'} title={t('Chat')} onClick={() => togglePanel('chat')}><MessageSquare size={20} aria-hidden="true" /></button>
          <button type="button" className="meet-call-control" disabled aria-label={t('Activities')} aria-description={t('Activities aren\'t available on this server.')} title={`${t('Activities')} — ${t('Activities aren\'t available on this server.')}`}><LayoutGrid size={20} aria-hidden="true" /></button>
          {meeting.host && (capabilities.meetingUpdate || capabilities.hostMute) && <button type="button" className={`meet-call-control${panel === 'host' ? ' is-active' : ''}`} aria-label={t('Host controls')} aria-pressed={panel === 'host'} title={t('Host controls')} onClick={() => togglePanel('host')}><Shield size={20} aria-hidden="true" /></button>}
          {meeting.host && !(capabilities.meetingUpdate || capabilities.hostMute) && <button type="button" className="meet-call-control" disabled aria-label={t('Host controls')} aria-description={t('Host controls aren\'t available on this server.')} title={`${t('Host controls')} — ${t('Host controls aren\'t available on this server.')}`}><Shield size={20} aria-hidden="true" /></button>}
        </div>
      </div>
      <LeaveDialog open={leaveOpen} onOpenChange={setLeaveOpen} onDisconnect={() => disconnectHere()} host={Boolean(meeting.host)} t={t} onLeave={() => void leaveMeeting()} onEnd={() => void endMeeting()} leaveBusy={leaveBusy} endBusy={endBusy} />
      <LayoutDialog open={layoutOpen} onOpenChange={setLayoutOpen} settings={settings} onChange={updateSettings} t={t} mediaAvailable={mediaAvailable} />
      <AddPeopleDialog open={inviteOpen} onOpenChange={open => { if (!open) setInviteError(''); setInviteOpen(open); }} t={t}
        capabilities={capabilities} busy={inviteBusy} error={inviteError} onAdd={emails => void addPeople(emails)}
        onCopyJoiningInfo={() => void copyJoiningInfo(meeting)} />
    </div>}

    {notice && <div className={`meet-notice${isCall ? ' meet-notice-dark' : ''}`} role="status">
      <span>{notice}</span>
      <button type="button" onClick={() => setNotice('')} aria-label={t('Close')} title={t('Close')}><X size={16} aria-hidden="true" /></button>
    </div>}

    <Dialog open={Boolean(createdMeeting)} onOpenChange={open => { if (!open) setCreatedMeeting(null); }}>
      <DialogContent className={`meet-dialog meet-created-dialog${resolvedTheme === 'dark' ? ' meet-dialog-dark' : ''}`}>
        <DialogHeader>
          <DialogTitle>{t('Meeting details')}</DialogTitle>
          <DialogDescription>{t('Meeting created')}</DialogDescription>
        </DialogHeader>
        <div className="meet-created-body">
          <h3>{createdMeeting?.title}</h3>
          <p className="meet-details-joining">{createdJoiningInfo}</p>
          {createdCalendarHref && <Link className="meet-created-calendar-link" to={createdCalendarHref} onClick={() => setCreatedMeeting(null)}>
            <CalendarDays size={15} aria-hidden="true" /><span>{t('Open in Calendar')}</span>
          </Link>}
        </div>
        <DialogFooter className="meet-dialog-actions">
          <ProductAction variant="primary" onClick={() => void copyJoiningInfo(createdMeeting)}><Copy size={16} aria-hidden="true" />{t('Copy joining info')}</ProductAction>
          <ProductAction variant="secondary" onClick={() => { setChatMeeting(createdMeeting); setCreatedMeeting(null); }}><MessageSquare size={16} aria-hidden="true" />{t('Send to Chat')}</ProductAction>
          <ProductAction variant="secondary" onClick={() => setCreatedMeeting(null)}>{t('Done')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <ScheduleDialog open={scheduleOpen} onOpenChange={open => { if (!scheduleBusy) { setScheduleOpen(open); if (!open) setScheduleError(''); } }}
      t={t} locale={locale} initialDate={selectedDay} busy={scheduleBusy} error={scheduleError} onSubmit={data => void createScheduledMeeting(data)} client={client} />
    <SendMeetingToChatDialog meeting={chatMeeting} accountId={account?.id} t={t} client={client} locale={locale}
      onClose={() => setChatMeeting(null)} onSent={() => { setChatMeeting(null); setNotice(t('Sent to Chat')); }} />
    <DeleteDialog target={deleteTarget} t={t} busy={deleteBusy} onClose={() => setDeleteTarget(null)} onConfirm={() => void confirmDeleteMeeting()} />

    <SettingsPanel open={settingsOpen} mode={settingsScope} section={settingsSection} onSectionChange={setSettingsSection}
      settings={settings} onChange={updateSettings} onClose={() => setSettingsOpen(false)} t={t}
      devices={devices} onSwitchAudioInput={switchAudioInput} onSwitchCamera={switchCamera}
      onSwitchCameraFacing={switchCameraFacing}
      onResolutionChange={changeResolution}
      onCaptionsChange={enabled => handleCaptionsChange(enabled)}
      onCaptionsLanguage={handleCaptionsLanguage}
      onTestSpeaker={testSpeaker} onRequestNotifications={() => void enableNotificationsFromSettings()}
      mediaSnapshot={settingsMediaForPanel} capabilities={{ ...previewMeetingCapabilities, mediaAvailable: panelMediaAvailable, turn: mediaCapabilities.turn }}
      notificationPermission={notificationPermission} />
    <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} t={t} />
  </div>;
}

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Check, Clock, Copy, Hand, MessageSquare, MicOff, PhoneOff, Plus, ScreenShare, Send, ShieldCheck, Users, Video, VideoOff, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { formatWhen } from '@/components/dashboard/WorkspaceAppsShared';
import { canJoinMeeting, meetingChatView, meetingPresence, meetingSelf } from '@/lib/meetingFormat';
import '@/styles/workspace-apps.css';

function newMeetingForm() { return { title: '', date: '', time: '10:00', waitingRoom: true, inviteeEmails: '' }; }
function MeetingChatList({ messages, accountId, locale, t }) {
  if (!messages.length) return <p className="apps-muted">{t('No messages yet. Say hello.')}</p>;
  return messages.map(message => <article key={message.id} className="meeting-chat-item" data-mine={message.authorUid === accountId || undefined}>
    <header><strong>{message.authorUid === accountId ? t('You') : message.email || t('Participant')}</strong><time dateTime={message.createdAt}>{formatWhen(message.createdAt, locale)}</time></header>
    <p>{message.body}</p>
  </article>);
}
export default function WorkspaceMeetings() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params, setParams] = useSearchParams(); const queryClient = useQueryClient();
  const activeId = params.get('meeting');
  const [dialogOpen, setDialogOpen] = useState(false); const [form, setForm] = useState(newMeetingForm()); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [notice, setNotice] = useState(''); const [deviceStatus, setDeviceStatus] = useState(null); const [joinError, setJoinError] = useState(''); const [joinBusy, setJoinBusy] = useState(false);
  const [chatDraft, setChatDraft] = useState(''); const [chatSending, setChatSending] = useState(false); const [chatError, setChatError] = useState('');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const listQuery = useQuery({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'list'], enabled: Boolean(account?.id && ctx?.workspaceId), retry: false, refetchInterval: 15000, queryFn: ({ signal }) => client.meetings(signal) });
  const detailQuery = useQuery({
    queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'detail', activeId], enabled: Boolean(account?.id && ctx?.workspaceId && activeId), retry: false, refetchInterval: 3500,
    queryFn: ({ signal }) => client.meeting(activeId, signal),
  });
  const meetings = listQuery.data?.meetings || []; const meeting = detailQuery.data || meetings.find(row => row.id === activeId) || null;
  const refresh = async () => { await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'list'] }),
    ...(activeId ? [queryClient.invalidateQueries({ queryKey: ['apps-meetings', account?.id, ctx?.workspaceId, 'detail', activeId] })] : []),
  ]); };
  useEffect(() => { setDeviceStatus(null); setJoinError(''); setChatDraft(''); setChatError(''); }, [activeId]);
  function openNew() { setForm(newMeetingForm()); setError(''); setDialogOpen(true); }
  async function createMeeting(event) {
    event.preventDefault(); if (busy || !form.title.trim()) return;
    setBusy(true); setError('');
    try {
      const scheduledAt = form.date ? new Date(`${form.date}T${form.time || '10:00'}:00`).toISOString() : null;
      const result = await client.createMeeting({ title: form.title.trim(), scheduledAt, waitingRoom: form.waitingRoom, inviteeEmails: form.inviteeEmails.split(',').map(value => value.trim()).filter(Boolean) });
      await refresh(); setDialogOpen(false); setParams({ meeting: result.id }); setNotice(t('Meeting created'));
    } catch (cause) { setError(cause?.message || t('Meeting could not be created.')); } finally { setBusy(false); }
  }
  async function testDevices() {
    setDeviceStatus({ state: 'testing' });
    if (!navigator.mediaDevices?.getUserMedia) { setDeviceStatus({ state: 'error', message: t('Camera and microphone are not available in this browser.') }); return; }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      setDeviceStatus({ state: 'ok', message: t('Camera and microphone are ready. Media stays off until an approved call provider is configured.') });
    } catch (cause) {
      setDeviceStatus({ state: 'error', message: cause?.name === 'NotAllowedError' ? t('Camera or microphone permission was not granted.') : t('A camera or microphone could not be found.') });
    } finally { stream?.getTracks().forEach(track => track.stop()); }
  }
  async function joinMeeting() {
    if (!meeting || joinBusy) return;
    setJoinBusy(true); setJoinError('');
    try { await client.joinMeeting(meeting.id, meeting.joinCode); await refresh(); }
    catch (cause) { setJoinError(cause?.message || t('Could not join this meeting.')); } finally { setJoinBusy(false); }
  }
  async function admit(uid) {
    if (!meeting) return;
    try { await client.admitMeetingParticipant(meeting.id, uid); await refresh(); }
    catch (cause) { setJoinError(cause?.message || t('Participant could not be admitted.')); }
  }
  async function leave() {
    if (!meeting) return;
    try { await client.leaveMeeting(meeting.id); await refresh(); }
    catch (cause) { setJoinError(cause?.message || t('Could not leave the meeting.')); }
  }
  async function end() {
    if (!meeting) return;
    try { await client.endMeeting(meeting.id); await refresh(); setNotice(t('Meeting ended')); }
    catch (cause) { setJoinError(cause?.message || t('Meeting could not be ended.')); }
  }
  async function copyCode() {
    if (!meeting) return;
    try { await navigator.clipboard.writeText(meeting.joinCode); setNotice(t('Meeting code copied')); } catch { setNotice(meeting.joinCode); }
  }
  async function sendChat(event) {
    event.preventDefault(); if (!meeting || chatSending || !chatDraft.trim()) return;
    setChatSending(true); setChatError('');
    try { await client.sendMeetingMessage(meeting.id, chatDraft.trim()); setChatDraft(''); await refresh(); }
    catch (cause) { setChatError(cause?.message || t('Message could not be sent.')); } finally { setChatSending(false); }
  }
  async function toggleHand() {
    if (!meeting || !self) return;
    try { await client.setMeetingHand(meeting.id, !self.handRaised); await refresh(); }
    catch (cause) { setJoinError(cause?.message || t('Hand raise could not be updated.')); }
  }
  const self = meetingSelf(meeting, account?.id);
  const presence = meetingPresence(meeting?.participants);
  const waiting = presence.waiting; const present = presence.present; const raisedCount = presence.raisedHands.length;
  const chatMessages = meetingChatView(meeting);
  const canJoin = canJoinMeeting(meeting, self);
  return <div className="v-page v-apps-page v-meetings-page" lang={locale}>
    <header className="apps-library-header">
      <div className="apps-library-title"><span className="apps-app-icon" aria-hidden="true"><Video size={23} strokeWidth={1.75} /></span><div><h1>{t('Meetings')}</h1><p>{t('Schedule, invite and manage safe meetings with pre-call checks.')}</p></div></div>
      <div className="apps-library-actions"><ProductAction variant="primary" onClick={openNew}><Plus size={16} aria-hidden="true" />{t('New meeting')}</ProductAction></div>
    </header>
    {notice && <div className="apps-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="meetings-layout">
      <aside className="meetings-list-pane" aria-label={t('Meetings')}>
        {listQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {listQuery.isError && <p className="files-dialog-error" role="alert">{t('Meetings could not be loaded.')}</p>}
        {!listQuery.isPending && !meetings.length && <div className="apps-library-empty compact"><span className="apps-empty-icon"><Video size={26} aria-hidden="true" /></span><h2>{t('No meetings yet')}</h2><p>{t('Create a meeting, invite participants, and share the code.')}</p></div>}
        <ul className="meetings-list">
          {meetings.map(item => <li key={item.id}>
            <button type="button" className="meeting-card" aria-current={activeId === item.id ? 'true' : undefined} onClick={() => setParams({ meeting: item.id })}>
              <span className="meeting-card-icon" data-status={item.status}><Video size={18} aria-hidden="true" /></span>
              <span className="meeting-card-copy"><strong>{item.title}</strong><em>{item.scheduledAt ? formatWhen(item.scheduledAt, locale) : t('Meet now')}</em><span>{item.host ? t('You host') : t('Invited')} · {t(item.status === 'active' ? 'Active' : item.status === 'ended' ? 'Ended' : 'Scheduled')}</span></span>
            </button>
          </li>)}
        </ul>
      </aside>
      <section className="meetings-room" aria-label={t('Meeting room')}>
        {!meeting ? <div className="apps-library-empty"><span className="apps-empty-icon"><Video size={30} aria-hidden="true" /></span><h2>{t('Select or create a meeting')}</h2><p>{t('Meeting rooms show honest device checks and block media until an approved provider is configured.')}</p><ProductAction variant="primary" onClick={openNew}><Plus size={16} aria-hidden="true" />{t('New meeting')}</ProductAction></div> : <>
          <header className="meetings-room-head"><div><h2>{meeting.title}</h2><span>{meeting.scheduledAt ? formatWhen(meeting.scheduledAt, locale) : t('Meet now')} · {t(meeting.status === 'active' ? 'Active' : meeting.status === 'ended' ? 'Ended' : 'Scheduled')}</span></div>
            <button type="button" className="meeting-code" onClick={copyCode}><span>{t('Code')}</span><strong>{meeting.joinCode}</strong><Copy size={14} aria-hidden="true" /></button></header>
          <div className="meeting-media-block" role="note"><AlertTriangle size={18} aria-hidden="true" /><div><strong>{t('Audio and video transport is blocked')}</strong><p>{t(meeting.media?.reason || 'An approved media provider is not configured.')}</p></div></div>
          <div className="meeting-gate">
            <div className="meeting-gate-card">
              <ShieldCheck size={24} aria-hidden="true" /><h3>{t('Pre-call check')}</h3>
              <p className="apps-muted">{t('Test your camera and microphone. They are released immediately after the check and never activate without your action.')}</p>
              <ProductAction variant="secondary" busy={deviceStatus?.state === 'testing'} onClick={testDevices}><Video size={16} aria-hidden="true" />{t('Test camera and microphone')}</ProductAction>
              {deviceStatus && deviceStatus.state !== 'testing' && <p className={deviceStatus.state === 'error' ? 'files-dialog-error' : 'meeting-device-ok'} role={deviceStatus.state === 'error' ? 'alert' : 'status'}>{deviceStatus.state === 'ok' && <Check size={15} aria-hidden="true" />}{deviceStatus.message}</p>}
            </div>
            {canJoin && <div className="meeting-gate-card">
              <Users size={24} aria-hidden="true" /><h3>{meeting.host ? t('You are the host') : t('You are invited')}</h3>
              <p className="apps-muted">{meeting.waitingRoom ? t('The waiting room is on. The host admits people before they enter.') : t('Participants can enter the room directly.')}</p>
              <ProductAction variant="primary" busy={joinBusy} onClick={joinMeeting}>{t(meeting.host ? 'Start meeting' : 'Join meeting')}</ProductAction>
              {joinError && <p className="files-dialog-error" role="alert">{joinError}</p>}
            </div>}
          </div>
          {self?.state === 'waiting' && <div className="meeting-waiting" role="status"><Clock size={22} aria-hidden="true" /><h3>{t('Waiting for the host to admit you')}</h3><p>{t('Keep this page open. The room updates automatically.')}</p><ProductAction variant="quiet" onClick={leave}>{t('Leave waiting room')}</ProductAction></div>}
          {self?.state === 'joined' && <div className="meeting-live">
            <div className="meeting-live-head"><span role="status">{t('{count} people in the room', { count: present.length })}{raisedCount > 0 ? ` · ${raisedCount === 1 ? t('1 raised hand') : t('{count} raised hands', { count: raisedCount })}` : ''}</span><div><button type="button" className="meeting-control" disabled aria-label={t('Microphone (media provider unavailable)')}><MicOff size={18} aria-hidden="true" /></button><button type="button" className="meeting-control" disabled aria-label={t('Camera (media provider unavailable)')}><VideoOff size={18} aria-hidden="true" /></button><button type="button" className="meeting-control" disabled aria-label={t('Screen share (media provider unavailable)')}><ScreenShare size={18} aria-hidden="true" /></button><button type="button" className="meeting-control meeting-hand-control" onClick={toggleHand} aria-pressed={Boolean(self?.handRaised)}><Hand size={18} aria-hidden="true" />{t(self?.handRaised ? 'Lower hand' : 'Raise hand')}</button><button type="button" className="meeting-control danger" onClick={leave}><PhoneOff size={18} aria-hidden="true" />{t('Leave')}</button>{meeting.host && <ProductAction variant="quiet" onClick={end}>{t('End for everyone')}</ProductAction>}</div></div>
            <div className="meeting-live-body">
              <div className="meeting-participants" role="list" aria-label={t('Participants')}>
                {present.map(person => <div key={person.uid} className="meeting-tile" role="listitem" data-raised={person.handRaised || undefined}>
                  <span className="meeting-avatar" aria-hidden="true">{person.email.slice(0, 1).toUpperCase()}</span>
                  <strong>{person.email}{person.uid === account?.id ? ` (${t('You')})` : ''}</strong>
                  <span>{person.role === 'host' ? t('Host') : t('Participant')}</span>
                  {person.handRaised && <span className="meeting-hand-badge"><Hand size={13} aria-hidden="true" />{t('Hand raised')}</span>}
                </div>)}
                {present.length === 0 && <p className="apps-muted">{t('No one is in the room yet.')}</p>}
              </div>
              <section className="meeting-chat" aria-label={t('Meeting chat')}>
                <header><h3><MessageSquare size={15} aria-hidden="true" />{t('Meeting chat')}</h3><span>{t('Messages stay with this meeting room.')}</span></header>
                <div className="meeting-chat-list" role="log" aria-live="polite"><MeetingChatList messages={chatMessages} accountId={account?.id} locale={locale} t={t} /></div>
                {self?.state === 'joined' && <form className="meeting-chat-composer" onSubmit={sendChat}>
                  <textarea className="v-field" rows={2} maxLength={2000} value={chatDraft} onChange={event => setChatDraft(event.target.value)} placeholder={t('Write to the room…')} aria-label={t('Meeting chat message')}
                    onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendChat(event); } }} />
                  <ProductAction variant="primary" type="submit" busy={chatSending} disabled={!chatDraft.trim()}><Send size={15} aria-hidden="true" />{t('Send message')}</ProductAction>
                  {chatError && <p className="files-dialog-error" role="alert">{chatError}</p>}
                </form>}
              </section>
            </div>
            {meeting.host && waiting.length > 0 && <section className="meeting-waiting-list"><h3>{t('Waiting room')}</h3><ul>{waiting.map(person => <li key={person.uid}><span>{person.email}</span><ProductAction variant="secondary" onClick={() => admit(person.uid)}>{t('Admit')}</ProductAction></li>)}</ul></section>}
          </div>}
          {meeting.status === 'ended' && <div className="meeting-waiting"><PhoneOff size={22} aria-hidden="true" /><h3>{t('This meeting has ended')}</h3><p>{t('Meeting attendance is closed.')}</p></div>}
          {meeting.status === 'ended' && chatMessages.length > 0 && <section className="meeting-chat meeting-chat-archived" aria-label={t('Meeting chat')}>
            <header><h3><MessageSquare size={15} aria-hidden="true" />{t('Meeting chat')}</h3><span>{t('Read-only after the meeting ends.')}</span></header>
            <div className="meeting-chat-list"><MeetingChatList messages={chatMessages} accountId={account?.id} locale={locale} t={t} /></div>
          </section>}
          {joinError && self?.state !== 'joined' && <p className="files-dialog-error" role="alert">{joinError}</p>}
        </>}
      </section>
    </div>
    <Dialog open={dialogOpen} onOpenChange={open => { if (!open && !busy) setDialogOpen(false); }}>
      <DialogContent className="files-dialog">
        <DialogHeader><DialogTitle>{t('New meeting')}</DialogTitle><DialogDescription>{t('Invite workspace members and choose whether a waiting room is used.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={createMeeting}>
          <label htmlFor="meeting-title">{t('Title')}</label><input id="meeting-title" autoFocus required maxLength={180} className="v-field" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} />
          <div className="cal-form-row"><label className="apps-field">{t('Date')}<input type="date" className="v-field" value={form.date} onChange={event => setForm({ ...form, date: event.target.value })} /></label>
            <label className="apps-field">{t('Time')}<input type="time" className="v-field" value={form.time} disabled={!form.date} onChange={event => setForm({ ...form, time: event.target.value })} /></label></div>
          <p className="apps-muted">{form.date ? t('Scheduled meetings also appear on your Calendar.') : t('Leave the date empty to create a meeting you can start now.')}</p>
          <label htmlFor="meeting-invitees">{t('Invite people by email')}</label><input id="meeting-invitees" className="v-field" value={form.inviteeEmails} onChange={event => setForm({ ...form, inviteeEmails: event.target.value })} placeholder={t('name@example.com')} />
          <label className="cal-check"><input type="checkbox" checked={form.waitingRoom} onChange={event => setForm({ ...form, waitingRoom: event.target.checked })} />{t('Use a waiting room')}</label>
          {error && <p className="files-dialog-error" role="alert">{error}</p>}
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" disabled={busy} onClick={() => setDialogOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" busy={busy} disabled={!form.title.trim()}>{t('Create meeting')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

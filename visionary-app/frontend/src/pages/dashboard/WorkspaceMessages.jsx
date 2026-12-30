import { useWorkspaceDraftScope } from '@/hooks/useWorkspaceDraftScope';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Bell, BellOff, Bold, CalendarPlus, CheckCircle2, Check, ChevronDown, ChevronRight, ChevronsUpDown, Clock, Code, Copy,
  Download, Ellipsis, ExternalLink, FileUp, Flag, Forward, Italic, Link2, List, ListOrdered, LogOut, MailOpen,
  MessageSquare, MessageSquarePlus, MessagesSquare, Paperclip, Pencil, Pin, PinOff, Quote, Reply, Search, Send, Settings, Smile,
  SquareCode, Star, Strikethrough, Trash2, Underline, Video, Volume2, VolumeX, X,
} from 'lucide-react';
import { messageTask, taskDestination } from '@/lib/taskOrigin';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import { cacheChatDrafts, cacheChatPreference, readChatDrafts, readChatPreference } from '@/services/continuityCache';
import ProductAction from '@/components/ui/ProductAction';
import { StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { FilesPickerDialog, RowTime, downloadBlob } from '@/components/dashboard/WorkspaceAppsShared';
import { meetingInviteLink, meetingInviteText, meetingTimeZone } from '@/lib/meetingFormat';
import {
  applyMessageFormat, avatarLabel, avatarTone, buildQuotedMessageBody, calendarEventPath, collectThread, conversationName, conversationPeerProfile,
  dateTimeInputValue, enrichPeopleWithDirectory, filterHomeConversations, formatMessageLink, highlightMessageQuery, insertMention,
  internalMessageRoute, isPersonalSpace, linkedMessageStep, linkPreviewFromText, meetingJoinPath, meetingSidebarItems, mentionDisplayLabel, mentionMatches, mentionQueryAt,
  messageAttachmentList, messageCapabilities, messagePreview, messageShortcut, messageTime, nextHourRange, normalizeDirectoryPeople,
  openPersonalSpace, privateSpaceAvailable, parseDateTimeInputValue, parseDrafts, parseGuestEmails, parseMeetCommand, parseMessageInline, parseMessageMarkup, parseSearchQuery,
  personDisplayName, safeAvatarUrl, sortConversations, stepConversation, threadReplyCounts, threadRootIdOf, topLevelMessages,
} from '@/lib/messageFormat';
import '@/styles/workspace-apps.css';
import '@/styles/workspace-messages.css';
import '@/styles/messages-google-material3.css';

const EMOJIS = ['👍', '❤️', '😂', '🎉', '👀', '✅'];
const REASONS = [['spam', 'Spam'], ['harassment', 'Harassment'], ['unsafe', 'Unsafe content'], ['other', 'Other']];
const nativeRoutes = { document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets', slide: '/dashboard/slides', form: '/dashboard/forms', canvas: '/dashboard/canvas', project: '/dashboard/projects' };
const DIRECT_PREVIEW_LIMIT = 7;
const SPACES_PREVIEW_LIMIT = 7;
const MAX_ATTACHMENTS = 5;
const PAUSE_OPTIONS = [['15 minutes', 15], ['1 hour', 60], ['8 hours', 480], ['24 hours', 1440]];
const NOTIFICATION_OPTIONS = [['all', 'All'], ['mentions', 'For mentions'], ['off', 'Off']];
const FORMAT_ACTIONS = [
  { id: 'strike', label: 'Strikethrough', icon: Strikethrough, keys: 'Ctrl+Shift+X' },
  { id: 'bold', label: 'Bold', icon: Bold, keys: 'Ctrl+B' },
  { id: 'italic', label: 'Italic', icon: Italic, keys: 'Ctrl+I' },
  { id: 'underline', label: 'Underline', icon: Underline },
  { id: 'bullet', label: 'Bulleted list', icon: List, keys: 'Ctrl+Shift+8' },
  { id: 'number', label: 'Numbered list', icon: ListOrdered, keys: 'Ctrl+Shift+7' },
  { id: 'quote', label: 'Block quote', icon: Quote },
  { id: 'link', label: 'Insert link', icon: Link2, keys: 'Ctrl+K' },
  { id: 'code', label: 'Code', icon: Code, keys: 'Ctrl+E' },
  { id: 'codeblock', label: 'Code block', icon: SquareCode },
];
const SHORTCUTS = [
  { keys: '?', label: 'Open Keyboard Shortcut help' },
  { keys: '/', label: 'Search in "Chats and Spaces"' },
  { keys: '/meet', label: 'Add video meeting' },
  { keys: 'q or Ctrl+Shift+K', label: 'New chat' },
  { keys: 'h then c', label: 'Focus on "Direct message" conversation list' },
  { keys: 'h then r', label: 'Focus on Spaces list' },
  { keys: 'Ctrl+O', label: 'Browse Spaces' },
  { keys: 'Ctrl+I', label: 'Create a Space' },
  { keys: '↑ / ↓', label: 'Focus on previous or next space or direct message' },
  { keys: 'r or Ctrl+S', label: 'Focus main reply box' },
  { keys: 'Ctrl+G', label: 'Open Space or Direct message menu' },
  { keys: 'Ctrl+J', label: 'Focus the last message' },
  { keys: 'Enter', label: 'Send reply' },
  { keys: 'Shift+Enter', label: 'Insert new line in message' },
  { keys: 'Esc', label: 'Return focus to sidebar' },
];

function readPreference(key, fallback) {
  return readChatPreference(key, fallback);
}

function writePreference(key, value) {
  cacheChatPreference(key, value);
}

function attachmentLabel(attachment, t) {
  return `${t(nativeRoutes[attachment.kind] ? 'Open attachment' : 'Download attachment')}: ${attachment.name}`;
}

function MessageTime({ message, locale, t }) {
  return <time dateTime={message.createdAt}>
    {messageTime(message.createdAt, locale)}{message.editedAt ? ` · ${t('Edited')}` : ''}
  </time>;
}

function Avatar({ name, seed, photoURL, className = '' }) {
  const src = safeAvatarUrl(photoURL);
  return <span className={`messages-avatar ${className}`.trim()} data-tone={avatarTone(seed || name)} aria-hidden="true">
    <span className="messages-avatar-initials">{avatarLabel(name)}</span>
    {src && <img className="messages-avatar-photo" src={src} alt="" loading="lazy" referrerPolicy="no-referrer"
      onError={event => { event.currentTarget.style.display = 'none'; }} />}
  </span>;
}

function LinkPreviewCard({ preview, t }) {
  if (!preview) return null;
  if (preview.route) {
    const label = preview.app === 'meetings'
      ? t('Join meeting')
      : preview.label && preview.label !== preview.href ? preview.label : t(preview.host || 'Link');
    return <Link className="messages-link-preview" data-internal="true" data-app={preview.app || undefined} to={preview.route} title={preview.route}>
      <span className="messages-link-preview-host">{t(preview.host || 'Link')}</span>
      <span className="messages-link-preview-label">{label}</span>
      {preview.app === 'meetings' ? <Video size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
    </Link>;
  }
  return <a className="messages-link-preview" href={preview.href} target="_blank" rel="noopener noreferrer" title={preview.href}>
    <span className="messages-link-preview-host">{preview.host || t('Link')}</span>
    <span className="messages-link-preview-label">{preview.label && preview.label !== preview.href ? preview.label : preview.href}</span>
    <ExternalLink size={13} aria-hidden="true" />
  </a>;
}

function MessageBadges({ message, t }) {
  if (!message.forwardedFromId && !message.starred && !message.pinned) return null;
  return <div className="messages-badges">
    {message.forwardedFromId && <span className="messages-badge"><Forward size={12} aria-hidden="true" />{t('Forwarded')}</span>}
    {message.starred && <span className="messages-badge" aria-label={t('Starred')} title={t('Starred')}><Star size={12} fill="currentColor" aria-hidden="true" /></span>}
    {message.pinned && <span className="messages-badge" aria-label={t('Pinned')} title={t('Pinned')}><Pin size={12} aria-hidden="true" /></span>}
  </div>;
}

function InlineToken({ token, members }) {
  if (token.type === 'bold') return <strong>{token.text}</strong>;
  if (token.type === 'italic') return <em>{token.text}</em>;
  if (token.type === 'strike') return <s>{token.text}</s>;
  if (token.type === 'underline') return <u>{token.text}</u>;
  if (token.type === 'code') return <code>{token.text}</code>;
  if (token.type === 'link') {
    const origin = typeof window === 'undefined' ? '' : window.location.origin;
    const route = internalMessageRoute(token.href, origin);
    if (route) return <Link to={route}>{token.text}</Link>;
    return <a href={token.href} target="_blank" rel="noopener noreferrer">{token.text}</a>;
  }
  if (token.type === 'mention') return <span className="messages-mention">{mentionDisplayLabel(token.text, members)}</span>;
  return token.text;
}

function MessageInline({ text, members }) {
  return parseMessageInline(text).map((token, index) => <InlineToken key={index} token={token} members={members} />);
}

function MessageBody({ text, members = [] }) {
  return parseMessageMarkup(text).map((token, index) => {
    if (token.type === 'list') {
      const ListTag = token.ordered ? 'ol' : 'ul';
      return <ListTag key={index} className="messages-list" start={token.ordered ? token.start : undefined}>
        {token.items.map((item, itemIndex) => <li key={itemIndex}><MessageInline text={item} members={members} /></li>)}
      </ListTag>;
    }
    if (token.type === 'codeblock') return <pre key={index} className="messages-code-block" data-language={token.language || undefined}><code>{token.text}</code></pre>;
    if (token.type === 'quote') return <blockquote key={index} className="messages-quote"><MessageInline text={token.text} members={members} /></blockquote>;
    return <InlineToken key={index} token={token} members={members} />;
  });
}

function MessageTaskDialog({ client, accountId, workspaceId, conversationId, messageId, t, onDismiss, onCreated }) {
  const [title, setTitle] = useState('');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const queryClient = useQueryClient();
  const listsQuery = useQuery({
    queryKey: ['apps-tasks', accountId, workspaceId, 'lists'], retry: false,
    queryFn: ({ signal }) => client.taskLists(signal),
  });
  const lists = (listsQuery.data?.lists || []).filter(list => ['owner', 'editor'].includes(list.capability));
  const listId = choice || (lists.length === 1 ? lists[0].id : '');
  const payload = messageTask({ title, listId, lists, conversationId, messageId });
  async function submit(event) {
    event.preventDefault();
    if (!payload || busy || listsQuery.isError || listsQuery.isFetching) return;
    setBusy(true); setError('');
    try {
      const result = await client.createTask(payload);
      void queryClient.invalidateQueries({ queryKey: ['apps-tasks', accountId, workspaceId] });
      onCreated(taskDestination(result, listId));
    } catch (cause) {
      setError(cause?.message || t('Task could not be saved.'));
      setBusy(false);
    }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onDismiss(); }}>
    <DialogContent className="files-dialog" closeDisabled={busy}>
      <DialogHeader><DialogTitle>{t('Create task')}</DialogTitle>
        <DialogDescription>{t('The task links to this message. Only conversation members can open it.')}</DialogDescription>
      </DialogHeader>
      <form className="files-dialog-form" onSubmit={submit}>
        <label htmlFor="message-task-name">{t('Title')}</label>
        <input id="message-task-name" className="v-field" autoFocus required maxLength={200} value={title} disabled={busy} onChange={event => setTitle(event.target.value)} />
        <label htmlFor="message-task-list">{t('Task list')}</label>
        <select className="v-field" id="message-task-list" value={listId} required disabled={busy || listsQuery.isFetching || listsQuery.isError || !lists.length} onChange={event => setChoice(event.target.value)}>
          <option value="" disabled>{listsQuery.isPending ? t('Loading…') : t('Choose a list')}</option>
          {lists.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        {listsQuery.isError && <p role="alert">{t('Task lists could not be loaded.')} <button type="button" onClick={() => void listsQuery.refetch()}>{t('Try again')}</button></p>}
        {listsQuery.isSuccess && !lists.length && <Link to="/dashboard/tasks">{t('Create a list in Tasks')}</Link>}
        {error && <p className="files-dialog-error" role="alert">{error}</p>}
        <DialogFooter className="files-dialog-actions">
          <ProductAction type="button" variant="quiet" disabled={busy} onClick={onDismiss}>{t('Cancel')}</ProductAction>
          <ProductAction type="submit" variant="primary" disabled={!payload || listsQuery.isFetching || listsQuery.isError || busy} busy={busy}>{t('Create task')}</ProductAction>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function MessageMenu({ label, locale, returnFocus, children }) {
  const trigger = useRef(null);
  return <DropdownMenu modal={false} onOpenChange={open => { if (open) returnFocus.current = trigger.current; }}>
    <DropdownMenuTrigger asChild>
      <button ref={trigger} type="button" className="apps-icon-btn" aria-label={label} title={label}><Ellipsis size={21} aria-hidden="true" /></button>
    </DropdownMenuTrigger>
    <DropdownMenuContent className="messages-action-menu" landmarkLabel={label} lang={locale} align="end" collisionPadding={10}
      onCloseAutoFocus={event => {
        // An action can transfer focus to a composer, editor or dialog.
        if (document.activeElement?.closest('[role="dialog"],.messages-edit,.messages-composer,.messages-report-form,.messages-emoji-picker,.chat-format-popover,.messages-forward-dialog')) event.preventDefault();
      }}>
      {children}
    </DropdownMenuContent>
  </DropdownMenu>;
}

function ConversationMenuItems({
  conversation, t, clientFeatures, canEdit, onMarkRead, onMarkUnread, onTogglePin, onToggleMute,
  onSetNotificationLevel, onPauseNotifications, onCopyLink, onEdit, onHide, onDeleteOrLeave, onOpenPopout, includePopout = false,
}) {
  if (!conversation) return null;
  const level = conversation.notificationLevel || (conversation.muted ? 'off' : 'all');
  return <>
    {includePopout && <DropdownMenuItem onSelect={() => onOpenPopout(conversation)}><ExternalLink aria-hidden="true" />{t('Open in a pop-up')}</DropdownMenuItem>}
    {Number(conversation.unreadCount) > 0
      ? <DropdownMenuItem onSelect={() => void onMarkRead(conversation)}><Check aria-hidden="true" />{t('Mark as read')}</DropdownMenuItem>
      : clientFeatures.markUnread && <DropdownMenuItem onSelect={() => void onMarkUnread(conversation)}><MailOpen aria-hidden="true" />{t('Mark as unread')}</DropdownMenuItem>}
    {clientFeatures.conversationPrefs && <DropdownMenuItem onSelect={() => void onTogglePin(conversation)}>
      {conversation.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
      {t(conversation.pinned ? 'Unpin conversation' : 'Pin conversation')}
    </DropdownMenuItem>}
    <DropdownMenuItem onSelect={() => void onToggleMute(conversation)}>
      {conversation.muted ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
      {t(conversation.muted ? 'Unmute conversation' : 'Mute conversation')}
    </DropdownMenuItem>
    {clientFeatures.conversationNotifications && <DropdownMenuSub>
      <DropdownMenuSubTrigger><Clock aria-hidden="true" />{t('Pause notifications')}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="messages-action-menu">
        {conversation.mutedUntil && <DropdownMenuItem onSelect={() => void onPauseNotifications(conversation, null)}><Bell aria-hidden="true" />{t('Resume notifications')}</DropdownMenuItem>}
        {conversation.mutedUntil && <DropdownMenuSeparator />}
        {PAUSE_OPTIONS.map(([label, minutes]) => <DropdownMenuItem key={label} onSelect={() => void onPauseNotifications(conversation, minutes)}><Clock aria-hidden="true" />{t(label)}</DropdownMenuItem>)}
      </DropdownMenuSubContent>
    </DropdownMenuSub>}
    {clientFeatures.conversationNotifications && <DropdownMenuSub>
      <DropdownMenuSubTrigger><Bell aria-hidden="true" />{t('Notifications')}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="messages-action-menu">
        <DropdownMenuRadioGroup value={level} onValueChange={value => void onSetNotificationLevel(conversation, value)}>
          {NOTIFICATION_OPTIONS.map(([value, label]) => <DropdownMenuRadioItem key={value} value={value}>{t(label)}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>}
    <DropdownMenuItem onSelect={() => void onCopyLink(conversation.id)}><Link2 aria-hidden="true" />{t('Copy link to this conversation')}</DropdownMenuItem>
    {canEdit && <DropdownMenuItem onSelect={() => onEdit(conversation)}><Pencil aria-hidden="true" />{t('Edit conversation')}</DropdownMenuItem>}
    <DropdownMenuSeparator />
    {clientFeatures.conversationPrefs && <DropdownMenuItem onSelect={() => void onHide(conversation)}><BellOff aria-hidden="true" />{t('Hide conversation')}</DropdownMenuItem>}
    <DropdownMenuItem className="messages-danger" onSelect={() => onDeleteOrLeave(conversation)}>
      <LogOut aria-hidden="true" />{t(conversation.kind === 'direct' ? 'Delete conversation' : 'Leave')}
    </DropdownMenuItem>
  </>;
}

function ConversationOptionsMenu({ conversation, label, locale, ...props }) {
  const trigger = useRef(null);
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <button ref={trigger} type="button" className="apps-icon-btn chat-row-action" aria-label={label} title={label}><Ellipsis size={18} aria-hidden="true" /></button>
    </DropdownMenuTrigger>
    <DropdownMenuContent className="messages-action-menu" landmarkLabel={label} lang={locale} align="end" collisionPadding={10}
      onCloseAutoFocus={event => { if (document.activeElement?.closest('[role="dialog"]')) event.preventDefault(); }}>
      <ConversationMenuItems conversation={conversation} {...props} />
    </DropdownMenuContent>
  </DropdownMenu>;
}

function SearchResultsList({ results, conversations, accountId, locale, t, onOpen }) {
  if (!results?.length) return <p className="apps-muted chat-search-empty">{t('No matching messages in your conversations.')}</p>;
  return <ul className="chat-search-results">{results.map(result => {
    const resultConversation = conversations.find(row => row.id === result.conversationId);
    const resultMember = resultConversation?.members?.find(member => member.uid === result.authorUid);
    const authorEmail = result.authorEmail || resultMember?.email || '';
    const authorName = result.authorUid === accountId ? t('You') : personDisplayName({ displayName: result.authorName || resultMember?.displayName, email: authorEmail }, t('Member'));
    const authorPhoto = result.authorPhotoURL || resultMember?.photoURL || '';
    const resultTitle = resultConversation ? conversationName(resultConversation, accountId, t('Conversation')) : (result.conversationTitle || t('Conversation'));
    return <li key={result.id}><button type="button" onClick={() => onOpen(result)}>
      <Avatar name={authorName} seed={authorEmail || authorName} photoURL={authorPhoto} className="messages-search-avatar" />
      <span className="messages-search-copy">
        <strong title={result.conversationTitle || resultTitle}>{resultTitle}</strong>
        <span className="messages-search-snippet">{highlightMessageQuery(result.snippet, result.query || '').map((part, index) => part.match ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>)}</span>
        <span className="messages-search-meta">
          {authorName} · <time dateTime={result.createdAt}>{messageTime(result.createdAt, locale)}</time>
          {result.hasAttachment && <Paperclip size={12} aria-label={t('Attachment')} />}
          {result.replyToId && <Reply size={12} aria-label={t('Thread')} />}
          {result.unread && <span className="chat-unread-dot" aria-label={t('{count} unread', { count: 1 })} />}
        </span>
      </span>
    </button></li>;
  })}</ul>;
}

function ThreadPanel({
  thread, accountId, locale, t, threadDraft, setThreadDraft, threadSending, threadError, online, sendThreadReply, openAttachment, onClose, members,
  followAvailable, onToggleFollow, focusMessageId,
}) {
  if (!thread.root) return null;
  const replyLabel = thread.replies.length === 1 ? t('1 reply') : t('{count} replies', { count: thread.replies.length.toLocaleString(locale) });
  const authorName = message => (message.authorUid === accountId ? t('You') : personDisplayName({ displayName: message.authorName, email: message.authorEmail }, t('Member')));
  const authorPhoto = message => message.authorPhotoURL || '';
  const renderMessage = (message, isRoot = false) => <article key={message.id} id={isRoot ? undefined : `messages-message-${message.id}`} data-message-row={isRoot ? undefined : true} tabIndex={-1}
    data-focused={focusMessageId === message.id || undefined} className={`messages-thread-card ${isRoot ? 'messages-thread-root' : 'messages-thread-reply'}`}>
    <header>
      <Avatar name={authorName(message)} seed={message.authorEmail || authorName(message)} photoURL={authorPhoto(message)} className="messages-thread-avatar" />
      <strong>{authorName(message)}</strong><MessageTime message={message} locale={locale} t={t} />
    </header>
    {message.deleted ? <p className="messages-deleted">{t('Message deleted')}</p> : message.body && <div className="messages-body"><MessageBody text={message.body} members={members} /></div>}
    <MessageBadges message={message} t={t} />
    {messageAttachmentList(message).map(attachment => <button key={attachment.id} type="button" className="messages-attachment" onClick={() => void openAttachment(message, attachment)} aria-label={attachmentLabel(attachment, t)}>
      <Paperclip size={15} aria-hidden="true" /><span>{attachment.name}</span>{nativeRoutes[attachment.kind] ? <ExternalLink size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
    </button>)}
  </article>;
  return <aside className="messages-thread-panel" aria-label={t('Thread')}>
    <header className="messages-thread-panel-head">
      <div><h3>{t('Thread')}</h3><span>{replyLabel}</span></div>
      {followAvailable && <button type="button" className="messages-thread-follow" aria-pressed={Boolean(thread.following)} onClick={onToggleFollow}
        title={t(thread.following ? 'Unfollow thread' : 'Follow thread')}>
        {thread.following ? <BellOff size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
        <span>{t(thread.following ? 'Unfollow thread' : 'Follow thread')}</span>
      </button>}
      <button type="button" className="apps-icon-btn messages-thread-close" onClick={onClose} disabled={threadSending} aria-label={t('Close thread')} title={t('Close thread')}><X size={18} aria-hidden="true" /></button>
    </header>
    <div className="messages-thread-panel-body">
      {renderMessage(thread.root, true)}
      {!thread.replies.length && <p className="apps-muted messages-thread-empty">{t('No replies yet. Start the thread below.')}</p>}
      {thread.replies.map(reply => renderMessage(reply))}
    </div>
    {threadError && <p className="files-dialog-error" role="alert">{threadError}</p>}
    <form className="messages-thread-composer" onSubmit={sendThreadReply}>
      <textarea className="v-field" rows={2} maxLength={4000} value={threadDraft} disabled={!online} readOnly={threadSending}
        onChange={event => setThreadDraft(event.target.value)} placeholder={online ? t('Reply in thread…') : t('Reconnect to send messages.')} aria-label={t('Thread reply')}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); void sendThreadReply(event); } }} />
      <ProductAction variant="primary" type="submit" busy={threadSending} disabled={!online || !threadDraft.trim()}><Send size={15} aria-hidden="true" />{t('Send')}</ProductAction>
    </form>
  </aside>;
}

function ChatSettingsDialog({
  open, onOpenChange, locale, t, chatMode, setChatMode, density, setDensity, liveMarkdown, setLiveMarkdown,
  linkPreviews, setLinkPreviews, desktopNotifications, setDesktopNotifications, permission, onEnableNotifications,
  doNotDisturb, setDoNotDisturb, restoreFocus,
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent lang={locale} className="files-dialog chat-settings-dialog" onCloseAutoFocus={restoreFocus}>
      <DialogHeader><DialogTitle>{t('Settings')}</DialogTitle></DialogHeader>
      <div className="chat-settings-body">
        <section className="chat-settings-section">
          <h3>{t('Notifications')}</h3>
          <div className="chat-settings-row">
            <span>{t('Desktop notifications')}</span>
            {permission === 'unsupported' && <span className="apps-muted">{t('Not available in this browser.')}</span>}
            {permission === 'granted' && <label className="chat-checkbox-row">
              <input type="checkbox" checked={desktopNotifications} onChange={event => setDesktopNotifications(event.target.checked)} />
              <span>{t('Allow chat notifications')}</span>
            </label>}
            {permission === 'default' && <ProductAction variant="secondary" type="button" onClick={() => void onEnableNotifications()}>{t('Turn on')}</ProductAction>}
          </div>
          {permission === 'denied' && <p className="apps-muted" role="status">{t('Notifications are blocked in this browser.')}</p>}
          <label className="chat-checkbox-row">
            <input type="checkbox" checked={doNotDisturb} onChange={event => setDoNotDisturb(event.target.checked)} />
            <span>{t('Do not disturb')}</span>
          </label>
        </section>
        <section className="chat-settings-section">
          <h3>{t('Message & Media')}</h3>
          <label className="chat-checkbox-row">
            <input type="checkbox" checked={liveMarkdown} onChange={event => setLiveMarkdown(event.target.checked)} />
            <span>{t('Live Markdown')}</span>
          </label>
          <label className="chat-checkbox-row">
            <input type="checkbox" checked={linkPreviews} onChange={event => setLinkPreviews(event.target.checked)} />
            <span>{t('Show link previews')}</span>
          </label>
        </section>
        <section className="chat-settings-section">
          <h3>{t('Appearance')}</h3>
          <fieldset className="chat-settings-group">
            <legend>{t('Mode')}</legend>
            {['system', 'light', 'dark'].map(value => <label key={value} className="chat-radio-row">
              <input type="radio" name="chat-appearance-mode" value={value} checked={chatMode === value} onChange={() => setChatMode(value)} />
              <span>{t(value === 'system' ? 'System' : value === 'light' ? 'Light' : 'Dark')}</span>
            </label>)}
          </fieldset>
          <fieldset className="chat-settings-group">
            <legend>{t('Density')}</legend>
            {['comfortable', 'compact'].map(value => <label key={value} className="chat-radio-row">
              <input type="radio" name="chat-appearance-density" value={value} checked={density === value} onChange={() => setDensity(value)} />
              <span>{t(value === 'comfortable' ? 'Comfortable' : 'Compact')}</span>
            </label>)}
          </fieldset>
        </section>
      </div>
      <DialogFooter className="files-dialog-actions">
        <ProductAction variant="quiet" type="button" onClick={() => onOpenChange(false)}>{t('Close')}</ProductAction>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function ShortcutsDialog({ open, onOpenChange, locale, t, restoreFocus, shortcutsEnabled, setShortcutsEnabled }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent lang={locale} className="files-dialog messages-shortcuts-dialog" onCloseAutoFocus={restoreFocus}>
      <DialogHeader><DialogTitle>{t('Keyboard shortcuts')}</DialogTitle></DialogHeader>
      <label className="chat-checkbox-row chat-shortcuts-enable">
        <input type="checkbox" checked={shortcutsEnabled} onChange={event => setShortcutsEnabled(event.target.checked)} />
        <span>{t('Enable keyboard shortcuts')}</span>
      </label>
      <dl className="messages-shortcut-list">
        {SHORTCUTS.map(row => <div key={row.keys}><dt>{t(row.label)}</dt><dd><kbd>{row.keys}</kbd></dd></div>)}
      </dl>
    </DialogContent>
  </Dialog>;
}

function EmptyChatIllustration({ label }) {
  return <svg className="chat-empty-art" viewBox="0 0 220 170" role="img" aria-label={label}>
    <rect x="56" y="28" width="112" height="76" rx="14" fill="none" stroke="currentColor" strokeWidth="2.5" />
    <rect x="44" y="42" width="112" height="76" rx="14" fill="var(--msg-surface)" stroke="currentColor" strokeWidth="2.5" />
    <path d="M72 62h56M72 76h40" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    <rect x="70" y="106" width="62" height="26" rx="13" fill="var(--msg-primary-container)" stroke="currentColor" strokeWidth="2.5" />
    <circle cx="152" cy="112" r="15" fill="var(--msg-success)" opacity="0.85" />
    <path d="M151 116l8 33 5-11 12-5-25-17z" fill="currentColor" />
    <rect x="84" y="114" width="34" height="10" rx="5" fill="var(--msg-primary)" opacity="0.8" />
  </svg>;
}

export default function WorkspaceMessages() {
  const { ctx } = useWorkspace();
  const { account } = useAuth();
  const draftScope = useWorkspaceDraftScope(account, ctx);
  return <ScopedMessages key={JSON.stringify(draftScope)} draftScope={draftScope} ctx={ctx} account={account} />;
}

function ScopedMessages({ draftScope, ctx, account }) {
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams(); const queryClient = useQueryClient();
  const activeId = params.get('c');
  const focusMessageId = params.get('m');
  const isPopout = params.get('popout') === '1';
  const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 900));
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 900px)');
    const handleResize = () => setSidebarOpen(wide.matches);
    wide.addEventListener('change', handleResize);
    return () => wide.removeEventListener('change', handleResize);
  }, []);
  const [expandedSections, setExpandedSections] = useState({ shortcuts: true, meetings: true, spaces: true, direct: true });
  const [activeView, setActiveView] = useState('home');
  const [showAllDirect, setShowAllDirect] = useState(false);
  const [showAllSpaces, setShowAllSpaces] = useState(false);
  const [sectionUnread, setSectionUnread] = useState({ spaces: false, direct: false });
  const [unreadOnly, setUnreadOnly] = useState(false); const [threadsOnly, setThreadsOnly] = useState(false);
  const [splitPaneOpen, setSplitPaneOpen] = useState(true);
  const [searchInput, setSearchInput] = useState(''); const [searchTerm, setSearchTerm] = useState('');
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false); const [inChatQuery, setInChatQuery] = useState('');
  const [headerPanel, setHeaderPanel] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatMode, setChatMode] = useState(() => readPreference('visionary-chat-mode', 'system'));
  const [density, setDensity] = useState(() => readPreference('visionary-chat-density', 'comfortable'));
  const [liveMarkdown, setLiveMarkdown] = useState(() => readPreference('visionary-chat-live-markdown', 'true') !== 'false');
  const [linkPreviews, setLinkPreviews] = useState(() => readPreference('visionary-chat-link-previews', 'true') !== 'false');
  const [desktopNotifications, setDesktopNotifications] = useState(() => readPreference('visionary-chat-desktop-notifications', 'false') === 'true');
  const [doNotDisturb, setDoNotDisturb] = useState(() => readPreference('visionary-chat-dnd', 'false') === 'true');
  const [notificationPermission, setNotificationPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const [shortcutsEnabled, setShortcutsEnabled] = useState(() => readPreference('visionary-chat-shortcuts', 'false') === 'true');
  const [dialogOpen, setDialogOpen] = useState(false); const [newMode, setNewMode] = useState('chat'); const [newTitle, setNewTitle] = useState('');
  const [contactSearch, setContactSearch] = useState(''); const [selectedContacts, setSelectedContacts] = useState([]);
  const [createBusy, setCreateBusy] = useState(false); const [createError, setCreateError] = useState('');
  const [directoryTerm, setDirectoryTerm] = useState('');
  const [taskSource, setTaskSource] = useState(null);
  const [meetingBusy, setMeetingBusy] = useState(false); const [integrationBanner, setIntegrationBanner] = useState(null);
  const [eventOpen, setEventOpen] = useState(false); const [eventTitle, setEventTitle] = useState('');
  const [eventStart, setEventStart] = useState(''); const [eventEnd, setEventEnd] = useState('');
  const [eventGuests, setEventGuests] = useState(''); const [eventDescription, setEventDescription] = useState('');
  const [eventAddMeeting, setEventAddMeeting] = useState(true); const [eventBusy, setEventBusy] = useState(false);
  const [eventError, setEventError] = useState('');
  const [drafts, setDrafts] = useState(() => parseDrafts(readChatDrafts(draftScope)));
  const [draft, setDraft] = useState(''); const [quote, setQuote] = useState(null); const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false); const [uploadError, setUploadError] = useState(''); const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sending, setSending] = useState(false); const [sendError, setSendError] = useState(''); const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState(null); const [editBody, setEditBody] = useState('');
  const [reactingId, setReactingId] = useState(null); const [reportingId, setReportingId] = useState(null); const [reportReason, setReportReason] = useState('spam'); const [reportNote, setReportNote] = useState('');
  const [forwarding, setForwarding] = useState(null); const [forwardSearch, setForwardSearch] = useState(''); const [forwardBusy, setForwardBusy] = useState(false); const [forwardError, setForwardError] = useState('');
  const [linkFallback, setLinkFallback] = useState('');
  const [threadError, setThreadError] = useState('');
  const [threadRootId, setThreadRootId] = useState(null); const [threadDraft, setThreadDraft] = useState(''); const [threadSending, setThreadSending] = useState(false);
  const [editOpen, setEditOpen] = useState(false); const [editTitle, setEditTitle] = useState(''); const [editDescription, setEditDescription] = useState('');
  const [editBusy, setEditBusy] = useState(false); const [editError, setEditError] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false); const [linkUrl, setLinkUrl] = useState(''); const [linkLabel, setLinkLabel] = useState(''); const [linkError, setLinkError] = useState('');
  const [formatOpen, setFormatOpen] = useState(false);
  const [mentionState, setMentionState] = useState(null); const [mentionIndex, setMentionIndex] = useState(0);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [confirm, setConfirm] = useState(null); const [confirmBusy, setConfirmBusy] = useState(false);
  const [threadConversationIds, setThreadConversationIds] = useState(() => new Set());
  const threadRef = useRef(null); const composerRef = useRef(null); const searchInputRef = useRef(null); const inlineSearchRef = useRef(null);
  const linkUrlRef = useRef(null); const sidebarRef = useRef(null); const directSectionRef = useRef(null); const spacesSectionRef = useRef(null); const homeListRef = useRef(null);
  const fileInputRef = useRef(null);
  const conversationMenuTriggerRef = useRef(null); const returnFocus = useRef(null); const shortcutPrefixRef = useRef(null); const shortcutTimerRef = useRef(null);
  const lastMarkedRef = useRef(null); const lastActiveRef = useRef(null); const stickRef = useRef(true); const scrollAnchorRef = useRef(null);
  const lastThreadReadRef = useRef(null); const lastNotifiedRef = useRef(null); const pendingThreadRef = useRef(null);
  const previousActiveRef = useRef(activeId); const draftRef = useRef(draft); const draftsRef = useRef(drafts);
  const linkRangeRef = useRef({ start: 0, end: 0 }); const messageLookup = useRef(null);
  const [lookupIssue, setLookupIssue] = useState(null);
  const lookupKey = activeId && focusMessageId ? JSON.stringify([account?.id, ctx?.workspaceId, activeId, focusMessageId]) : null;
  draftRef.current = draft; draftsRef.current = drafts;

  function restoreMenuFocus(event) {
    if (returnFocus.current?.isConnected) {
      event.preventDefault();
      returnFocus.current.focus();
    }
  }

  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);

  useEffect(() => { writePreference('visionary-chat-mode', chatMode); }, [chatMode]);
  useEffect(() => { writePreference('visionary-chat-density', density); }, [density]);
  useEffect(() => { writePreference('visionary-chat-live-markdown', String(liveMarkdown)); }, [liveMarkdown]);
  useEffect(() => { writePreference('visionary-chat-link-previews', String(linkPreviews)); }, [linkPreviews]);
  useEffect(() => { writePreference('visionary-chat-desktop-notifications', String(desktopNotifications)); }, [desktopNotifications]);
  useEffect(() => { writePreference('visionary-chat-dnd', String(doNotDisturb)); }, [doNotDisturb]);
  useEffect(() => { writePreference('visionary-chat-shortcuts', String(shortcutsEnabled)); }, [shortcutsEnabled]);
  useEffect(() => { cacheChatDrafts(draftScope, JSON.stringify(drafts)); }, [draftScope, drafts]);
  useEffect(() => { if (settingsOpen && typeof Notification !== 'undefined') setNotificationPermission(Notification.permission); }, [settingsOpen]);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); }; }, []);
  useEffect(() => {
    if (!dialogOpen) { setDirectoryTerm(''); return undefined; }
    const handle = window.setTimeout(() => setDirectoryTerm(contactSearch.trim()), 220);
    return () => window.clearTimeout(handle);
  }, [contactSearch, dialogOpen]);

  const directorySupported = typeof client.workspaceDirectory === 'function';
  const directoryTermForQuery = dialogOpen ? directoryTerm : '';
  const directoryQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'directory', directoryTermForQuery],
    enabled: Boolean(account?.id && ctx?.workspaceId && directorySupported && (dialogOpen || mentionState || forwarding)),
    retry: false, placeholderData: previous => previous,
    queryFn: ({ signal }) => client.workspaceDirectory(directoryTermForQuery, signal),
  });
  const contactsQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'contacts'],
    enabled: Boolean(account?.id && ctx?.workspaceId && dialogOpen && !directorySupported), retry: false,
    queryFn: ({ signal }) => client.messageContacts(signal),
  });
  const directoryPeople = useMemo(() => normalizeDirectoryPeople(directoryQuery.data, { selfUid: account?.id, selfEmail: account?.email }), [directoryQuery.data, account?.id, account?.email]);
  const contacts = useMemo(() => (directorySupported ? directoryPeople : (contactsQuery.data?.contacts || [])).filter(contact => !contact.self), [directorySupported, directoryPeople, contactsQuery.data]);
  const peopleQuery = directorySupported ? directoryQuery : contactsQuery;
  const privateOnly = dialogOpen && privateSpaceAvailable(peopleQuery, contacts, selectedContacts, contactSearch, directoryTermForQuery);
  const personalChat = privateOnly && newMode === 'chat';
  const meetingsSupported = typeof client.meetings === 'function';
  const meetingsQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'meetings'],
    enabled: Boolean(account?.id && ctx?.workspaceId && meetingsSupported && expandedSections.meetings),
    retry: false, refetchInterval: 30000,
    queryFn: ({ signal }) => client.meetings(signal),
  });
  const sidebarMeetings = useMemo(() => meetingSidebarItems(meetingsQuery.data?.meetings, { limit: 5 }), [meetingsQuery.data]);
  const conversationsQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'], enabled: Boolean(account?.id && ctx?.workspaceId), retry: false, refetchInterval: 6000,
    queryFn: ({ signal }) => client.conversations(signal),
  });
  const conversations = useMemo(() => sortConversations(conversationsQuery.data?.conversations || []), [conversationsQuery.data]);
  const activeConversation = conversations.find(row => row.id === activeId) || null;
  const showConversationPane = Boolean(activeId || (splitPaneOpen && conversations.length));
  const personalSpace = isPersonalSpace(activeConversation, account?.id, ctx?.workspaceId);
  const canEditConversation = Boolean(activeConversation && activeConversation.kind !== 'direct' && (activeConversation.createdBy === account?.id || activeConversation.members?.some(member => member.uid === account?.id && member.role === 'owner')));
  const directConversations = useMemo(() => conversations.filter(row => row.kind === 'direct' && (!sectionUnread.direct || Number(row.unreadCount) > 0)), [conversations, sectionUnread.direct]);
  const spacesConversations = useMemo(() => conversations.filter(row => row.kind !== 'direct' && (!sectionUnread.spaces || Number(row.unreadCount) > 0)), [conversations, sectionUnread.spaces]);
  const visibleDirectConversations = showAllDirect ? directConversations : directConversations.slice(0, DIRECT_PREVIEW_LIMIT);
  const visibleSpacesConversations = showAllSpaces ? spacesConversations : spacesConversations.slice(0, SPACES_PREVIEW_LIMIT);
  const visibleConversations = useMemo(() => filterHomeConversations(conversations, { unreadOnly, threadsOnly, threadIds: threadConversationIds }), [conversations, unreadOnly, threadsOnly, threadConversationIds]);
  const threadQuery = useInfiniteQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId], enabled: Boolean(account?.id && ctx?.workspaceId && activeConversation), retry: false, refetchInterval: 3500,
    initialPageParam: null,
    getNextPageParam: lastPage => (lastPage?.hasMore && lastPage?.nextCursor ? lastPage.nextCursor : undefined),
    queryFn: ({ signal, pageParam }) => client.messages(activeId, pageParam ? { before: pageParam } : {}, signal),
  });
  const messages = useMemo(() => {
    const pages = threadQuery.data?.pages || [];
    return [...pages].reverse().flatMap(page => (Array.isArray(page?.messages) ? page.messages : []));
  }, [threadQuery.data]);
  const capabilities = useMemo(() => messageCapabilities(
    conversations, messages, threadQuery.data?.pages?.[0] || conversationsQuery.data || null,
  ), [conversations, messages, threadQuery.data, conversationsQuery.data]);
  const clientFeatures = useMemo(() => ({
    messageStars: capabilities.messageStars && typeof client.starMessage === 'function' && typeof client.starredMessages === 'function',
    messagePins: capabilities.messagePins && typeof client.pinMessage === 'function' && typeof client.pinnedMessages === 'function',
    forward: capabilities.forward && typeof client.forwardMessage === 'function',
    mentionsInbox: capabilities.mentionsInbox && typeof client.messageMentions === 'function',
    threadEndpoint: capabilities.threadEndpoint && typeof client.messageThread === 'function',
    threadFollow: capabilities.threadFollow && typeof client.followMessageThread === 'function' && typeof client.markMessageThreadRead === 'function',
    multiAttachments: capabilities.multiAttachments && typeof client.forwardMessage === 'function' && String(client.sendMessage).includes('attachmentItemIds'),
    conversationPrefs: capabilities.conversationPrefs,
    conversationNotifications: capabilities.conversationNotifications,
    markUnread: capabilities.markUnread && typeof client.markConversationUnread === 'function',
    searchFilters: capabilities.searchFilters,
    pinnedMessages: capabilities.pinnedMessages && typeof client.pinnedMessages === 'function',
  }), [capabilities, client]);
  const threadDataQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId, threadRootId],
    enabled: Boolean(account?.id && ctx?.workspaceId && activeId && threadRootId && clientFeatures.threadEndpoint),
    retry: false, refetchInterval: 3500,
    queryFn: ({ signal }) => client.messageThread(threadRootId, signal),
  });
  const localThread = useMemo(() => (threadRootId ? collectThread(messages, threadRootId) : { root: null, replies: [] }), [messages, threadRootId]);
  const thread = useMemo(() => {
    const data = threadDataQuery.data;
    if (data?.root && (data.root.id === threadRootId || localThread.root?.id === data.root.id)) {
      return { root: data.root, replies: data.replies || [], following: Boolean(data.following), unreadCount: Number(data.unreadCount) || 0 };
    }
    return { ...localThread, following: true, unreadCount: 0 };
  }, [threadDataQuery.data, localThread, threadRootId]);
  const replyCounts = useMemo(() => threadReplyCounts(messages), [messages]);
  const latestMessage = messages[messages.length - 1] || null;
  const members = activeConversation?.members || [];
  const displayMembers = useMemo(() => (directorySupported ? enrichPeopleWithDirectory(members, directoryPeople) : members), [members, directoryPeople, directorySupported]);
  const mentionOptions = useMemo(() => (mentionState && activeConversation ? mentionMatches(displayMembers, mentionState.query, account?.id) : []), [mentionState, activeConversation, displayMembers, account?.id]);
  const topLevel = useMemo(() => topLevelMessages(messages), [messages]);
  const threadRoots = useMemo(() => topLevel.filter(message => (Number(message.replyCount) || replyCounts.get(message.id) || 0) > 0), [topLevel, replyCounts]);
  const sharedMessages = useMemo(() => messages.filter(message => messageAttachmentList(message).length > 0), [messages]);
  const displayedMessages = useMemo(() => {
    const term = inChatQuery.trim().toLowerCase();
    const base = inChatSearchOpen && term ? messages : topLevel;
    if (!inChatSearchOpen || !term) return base;
    return base.filter(message => {
      const author = message.authorUid === account?.id ? 'you' : personDisplayName({ displayName: message.authorName, email: message.authorEmail }, '');
      return [message.body, author, message.authorEmail, ...messageAttachmentList(message).map(item => item.name), message.replyTo?.body].filter(Boolean).join(' ').toLowerCase().includes(term);
    });
  }, [messages, topLevel, inChatSearchOpen, inChatQuery, account?.id]);
  const searchQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'search', searchTerm], enabled: Boolean(account?.id && ctx?.workspaceId && searchTerm), retry: false,
    queryFn: ({ signal }) => client.messageSearch(searchTerm, signal),
  });
  const canMentionsEndpoint = clientFeatures.mentionsInbox;
  const mentionsQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'mentions', account?.email, canMentionsEndpoint],
    enabled: Boolean(account?.id && ctx?.workspaceId && account?.email && (canMentionsEndpoint || activeView === 'mentions')), retry: false,
    refetchInterval: canMentionsEndpoint ? 15000 : false,
    queryFn: ({ signal }) => (canMentionsEndpoint ? client.messageMentions(signal) : client.messageSearch('@' + account.email, signal)),
  });
  const starredQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'starred'],
    enabled: Boolean(account?.id && ctx?.workspaceId && activeView === 'starred' && clientFeatures.messageStars),
    retry: false,
    queryFn: ({ signal }) => client.starredMessages(signal),
  });
  const pinnedQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'pinned', activeId],
    enabled: Boolean(account?.id && ctx?.workspaceId && activeId && headerPanel === 'pinned' && clientFeatures.pinnedMessages),
    retry: false,
    queryFn: ({ signal }) => client.pinnedMessages(activeId, signal),
  });
  const filteredContacts = useMemo(() => {
    const term = contactSearch.trim().toLowerCase();
    if (!term) return contacts;
    return contacts.filter(contact => String(contact.email || '').toLowerCase().includes(term) || personDisplayName(contact).toLowerCase().includes(term));
  }, [contacts, contactSearch]);
  const activePeer = useMemo(() => enrichPeopleWithDirectory(
    [conversationPeerProfile(activeConversation, account?.id)], directoryPeople,
  )[0] || { uid: '', email: '', displayName: '', photoURL: '' }, [activeConversation, account?.id, directoryPeople]);
  const activeName = activeConversation
    ? (activeConversation.kind === 'direct'
      ? (activePeer.displayName || conversationName(activeConversation, account?.id, t('Direct message')))
      : conversationName(activeConversation, account?.id, t('Conversation')))
    : '';
  const activePeerEmail = activePeer.email;
  const hasThread = Boolean(threadRootId && (thread.root || threadDataQuery.isPending));
  const searchParsed = useMemo(() => parseSearchQuery(searchTerm), [searchTerm]);
  const mentionUnread = Number(mentionsQuery.data?.unreadCount) || 0;
  const forwardTargets = useMemo(() => {
    const term = forwardSearch.trim().toLowerCase();
    return conversations.filter(conversation => {
      if (!forwarding || conversation.id === forwarding.conversationId) return false;
      if (!term) return true;
      const basePeer = conversationPeerProfile(conversation, account?.id);
      const peer = enrichPeopleWithDirectory([basePeer], directoryPeople)[0] || basePeer;
      const name = conversation.kind === 'direct'
        ? (peer.displayName || conversationName(conversation, account?.id, t('Direct message')))
        : conversationName(conversation, account?.id, t('Conversation'));
      return name.toLowerCase().includes(term) || peer.email.toLowerCase().includes(term) || String(conversation.title || '').toLowerCase().includes(term);
    });
  }, [conversations, forwarding, forwardSearch, account?.id, directoryPeople, t]);
  function displayPeer(conversation) {
    const base = conversationPeerProfile(conversation, account?.id);
    if (!directoryPeople.length) return base;
    return enrichPeopleWithDirectory([base], directoryPeople)[0] || base;
  }
  function displayConversationName(conversation, peer = displayPeer(conversation)) {
    if (conversation?.kind === 'direct') return peer.displayName || conversationName(conversation, account?.id, t('Direct message'));
    return conversationName(conversation, account?.id, t('Conversation'));
  }

  useEffect(() => {
    if (!activeId || !messages.length) return;
    const hasReplies = messages.some(message => message.replyToId || message.replyTo);
    if (!hasReplies) return;
    setThreadConversationIds(previous => previous.has(activeId) ? previous : new Set(previous).add(activeId));
  }, [activeId, messages]);

  useEffect(() => {
    if (!formatOpen) return undefined;
    function closeOnOutside(event) {
      if (event.target?.closest?.('.chat-format-popover, .chat-format-trigger')) return;
      setFormatOpen(false);
    }
    document.addEventListener('pointerdown', closeOnOutside);
    return () => document.removeEventListener('pointerdown', closeOnOutside);
  }, [formatOpen]);

  useEffect(() => {
    if (!attachMenuOpen) return undefined;
    function closeOnOutside(event) {
      if (event.target?.closest?.('.messages-attach-wrap')) return;
      setAttachMenuOpen(false);
    }
    document.addEventListener('pointerdown', closeOnOutside);
    return () => document.removeEventListener('pointerdown', closeOnOutside);
  }, [attachMenuOpen]);

  useEffect(() => {
    const latest = messages[messages.length - 1];
    if (!activeId || !latest || latest.deleted || latest.authorUid === account?.id || !online) return;
    if (lastMarkedRef.current === latest.id) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    lastMarkedRef.current = latest.id;
    client.markConversationRead(activeId).then(() => queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] })).catch(() => { if (lastMarkedRef.current === latest.id) lastMarkedRef.current = null; });
  }, [activeId, messages, account?.id, online, client, queryClient, ctx?.workspaceId]);

  useEffect(() => {
    if (!threadRootId || !clientFeatures.threadFollow || !activeId) return;
    const key = `${activeId}:${threadRootId}`;
    if (lastThreadReadRef.current === key) return;
    lastThreadReadRef.current = key;
    client.markMessageThreadRead(threadRootId).then(() => {
      void queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId, threadRootId] });
      void queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] });
    }).catch(() => { if (lastThreadReadRef.current === key) lastThreadReadRef.current = null; });
  }, [threadRootId, activeId, clientFeatures.threadFollow, client, account?.id, ctx?.workspaceId, queryClient]);

  useEffect(() => {
    if (!conversations.length) return;
    const previous = lastNotifiedRef.current;
    const next = new Map();
    for (const conversation of conversations) {
      const lastId = conversation.lastMessage?.id || null;
      next.set(conversation.id, lastId);
      if (!previous) continue;
      if (!lastId || previous.get(conversation.id) === lastId) continue;
      if (conversation.lastMessage?.authorUid === account?.id) continue;
      if (conversation.id === activeId && typeof document !== 'undefined' && document.visibilityState === 'visible') continue;
      if (!desktopNotifications || doNotDisturb || notificationPermission !== 'granted' || !online) continue;
      if (conversation.muted || conversation.notificationLevel === 'off') continue;
      if (conversation.notificationLevel === 'mentions' && account?.email && !String(conversation.lastMessage?.body || '').toLowerCase().includes('@' + String(account.email).toLowerCase())) continue;
      try {
        const title = conversationName(conversation, account?.id, t('Conversation'));
        new Notification(t('Chat'), { body: `${title}: ${previewFor(conversation)}`, tag: conversation.id });
      } catch { /* browser notifications are best effort while the page is open */ }
    }
    lastNotifiedRef.current = next;
  }, [conversations, activeId, account?.id, account?.email, desktopNotifications, doNotDisturb, notificationPermission, online, t]);

  useEffect(() => {
    const node = threadRef.current;
    if (!node) return;
    if (scrollAnchorRef.current) {
      node.scrollTop = node.scrollHeight - scrollAnchorRef.current.height + scrollAnchorRef.current.top;
      scrollAnchorRef.current = null;
      return;
    }
    const switched = lastActiveRef.current !== activeId;
    lastActiveRef.current = activeId;
    if (switched) stickRef.current = true;
    if (switched || stickRef.current) node.scrollTop = node.scrollHeight;
  }, [activeId, messages.length, latestMessage?.id, account?.id, threadRootId]);

  useEffect(() => {
    if (messageLookup.current?.key !== lookupKey) {
      messageLookup.current = { key: lookupKey, requested: new Set(), done: false };
      setLookupIssue(null);
    }
    const lookup = messageLookup.current;
    if (!lookupKey || lookup.done || !activeConversation || inChatQuery.trim() || !threadRef.current) return;
    const node = document.getElementById(`messages-message-${focusMessageId}`);
    if (node && (messages.some(row => row.id === focusMessageId) || thread.replies?.some(row => row.id === focusMessageId))) {
      lookup.done = true;
      setLookupIssue(null);
      stickRef.current = false;
      node.scrollIntoView({ block: 'center' });
      node.focus?.({ preventScroll: true });
      return;
    }
    const step = linkedMessageStep({
      messageId: focusMessageId, messages, threadId: threadRootId,
      lastPage: threadQuery.data?.pages?.at(-1), requested: lookup.requested,
      waiting: threadQuery.isPending || threadQuery.isFetching || (threadRootId && threadDataQuery.isFetching)
        || (lookup.inFlight && lookup.inFlight === threadQuery.data?.pages?.at(-1)?.nextCursor),
      failed: threadQuery.isError,
    });
    if (step.action === 'thread') {
      setThreadRootId(step.rootId);
    } else if (step.action === 'fetch') {
      // Claim the cursor before scheduling work. Strict Mode and background
      // refreshes must never request the same history page twice.
      lookup.requested.add(step.cursor);
      lookup.inFlight = step.cursor;
      setLookupIssue(null);
      void threadQuery.fetchNextPage({ cancelRefetch: false }).finally(() => {
        if (lookup.inFlight === step.cursor) lookup.inFlight = null;
      });
    } else if (step.action !== 'wait') {
      setLookupIssue(previous => previous?.key === lookupKey && previous.action === step.action
        ? previous : { key: lookupKey, action: step.action });
    }
  }, [lookupKey, activeConversation, focusMessageId, messages, thread, threadRootId,
    threadQuery.data, threadQuery.isPending, threadQuery.isFetching, threadQuery.isError,
    threadDataQuery.isFetching, inChatQuery, splitPaneOpen]);

  useEffect(() => {
    const previousId = previousActiveRef.current;
    if (previousId && previousId !== activeId) {
      const outgoing = draftRef.current;
      const nextDrafts = { ...draftsRef.current };
      if (outgoing.trim()) nextDrafts[previousId] = outgoing; else delete nextDrafts[previousId];
      draftsRef.current = nextDrafts;
      setDrafts(nextDrafts);
    }
    previousActiveRef.current = activeId;
    setQuote(null); setAttachments([]); setUploading(false); setUploadError(''); setAttachMenuOpen(false);
    setDraft(activeId ? (draftsRef.current[activeId] || '') : '');
    setSendError(''); setEditingId(null); setReactingId(null); setReportingId(null); setReportNote('');
    setForwarding(null); setForwardSearch(''); setForwardError(''); setLinkFallback('');
    setThreadError(''); setThreadDraft(''); setEditOpen(false); setConfirm(null); setLinkOpen(false); setLinkUrl('');
    setLinkLabel(''); setLinkError(''); setFormatOpen(false); setMentionState(null); setMentionIndex(0); setHeaderPanel(null);
    setInChatSearchOpen(false); setInChatQuery(''); setReportReason('spam');
    setTaskSource(null); setIntegrationBanner(null); setEventOpen(false); setEventError(''); setEventTitle(''); setEventStart('');
    setEventEnd(''); setEventGuests(''); setEventDescription(''); setEventAddMeeting(true);
    const fromParam = params.get('t');
    const nextThread = pendingThreadRef.current || fromParam || null;
    pendingThreadRef.current = null;
    setThreadRootId(nextThread);
    if (activeId) setSplitPaneOpen(true);
  }, [activeId]);

  function openNewChat(mode = 'chat') {
    setNewMode(mode); setNewTitle(''); setSelectedContacts([]); setContactSearch(''); setCreateError(''); setDialogOpen(true);
  }
  function openConversation(conversationId) {
    pendingThreadRef.current = null;
    setActiveView('home'); setSearchTerm(''); setSearchInput(''); setHeaderPanel(null); setSplitPaneOpen(true); setParams({ c: conversationId });
    if (typeof window !== 'undefined' && window.innerWidth < 900) setSidebarOpen(false);
  }
  function selectView(view) {
    pendingThreadRef.current = null;
    setActiveView(view); setSearchTerm(''); setSearchInput(''); setHeaderPanel(null); setParams({});
    if (typeof window !== 'undefined' && window.innerWidth < 900) setSidebarOpen(false);
  }
  function clearSearch() { setSearchTerm(''); setSearchInput(''); }
  function submitSearch(event) {
    event.preventDefault();
    const next = searchInput.trim();
    if (!next) { clearSearch(); return; }
    setSearchTerm(next); setActiveView('home'); setParams({});
  }
  function openSearchResult(result) {
    const root = result.threadRootId || (result.replyToId ? result.replyToId : null);
    pendingThreadRef.current = root;
    setSearchTerm(''); setSearchInput(''); setActiveView('home'); setSplitPaneOpen(true);
    setThreadRootId(root);
    setParams({ c: result.conversationId, m: result.id, ...(root ? { t: root } : {}) });
    if (typeof window !== 'undefined' && window.innerWidth < 900) setSidebarOpen(false);
  }
  function openPopout(conversationId) {
    if (!conversationId) return;
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('c', conversationId);
    url.searchParams.set('popout', '1');
    const popup = window.open(url.toString(), `visionary-chat-${conversationId}`, 'popup=yes,width=480,height=760');
    if (!popup) setNotice(t('Pop-up was blocked by your browser.'));
    else popup.focus?.();
  }
  function stepVisibleConversation(step) {
    if (activeView !== 'home' || searchTerm) return;
    const next = stepConversation(visibleConversations, activeId, step);
    if (next) openConversation(next);
  }
  function lastMessageElement() {
    const node = threadRef.current;
    if (!node) return null;
    const rows = node.querySelectorAll('[data-message-row]');
    return rows[rows.length - 1] || null;
  }
  function toggleSection(section) { setExpandedSections(previous => ({ ...previous, [section]: !previous[section] })); }
  function toggleSectionUnread(section) { setSectionUnread(previous => ({ ...previous, [section]: !previous[section] })); }
  function toggleSectionAll(section) {
    if (section === 'direct') setShowAllDirect(open => !open);
    else if (section === 'spaces') setShowAllSpaces(open => !open);
  }

  useEffect(() => {
    function handleShortcut(event) {
      const target = event.target;
      const typing = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable));
      const dialogOpenNow = Boolean(dialogOpen || editOpen || shortcutsOpen || confirm || pickerOpen || settingsOpen || forwarding || linkFallback || eventOpen);
      if (event.key === 'Escape') {
        if (typing || dialogOpenNow) return;
        if (attachMenuOpen) { setAttachMenuOpen(false); return; }
        if (formatOpen) { setFormatOpen(false); return; }
        if (linkOpen) { setLinkOpen(false); setLinkError(''); return; }
        if (threadRootId) { closeThread(); return; }
        if (headerPanel) { setHeaderPanel(null); return; }
        if (inChatSearchOpen) { setInChatSearchOpen(false); setInChatQuery(''); return; }
        sidebarRef.current?.focus?.();
        return;
      }
      const prefix = shortcutPrefixRef.current;
      const action = messageShortcut(event.key, {
        typing, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
        dialogOpen: dialogOpenNow, enabled: shortcutsEnabled, prefix,
      });
      if (!action) { if (prefix && !typing) shortcutPrefixRef.current = null; return; }
      if (action === 'prefix-h') {
        shortcutPrefixRef.current = 'h';
        window.clearTimeout(shortcutTimerRef.current);
        shortcutTimerRef.current = window.setTimeout(() => { shortcutPrefixRef.current = null; }, 1500);
        return;
      }
      shortcutPrefixRef.current = null;
      event.preventDefault();
      if (action === 'search') { setSearchTerm(''); searchInputRef.current?.focus(); }
      else if (action === 'help') setShortcutsOpen(true);
      else if (action === 'new-chat') openNewChat('chat');
      else if (action === 'create-space') openNewChat('space');
      else if (action === 'browse-spaces' || action === 'focus-home') homeListRef.current?.focus?.();
      else if (action === 'focus-dms') directSectionRef.current?.focus?.();
      else if (action === 'focus-reply') { if (activeConversation) composerRef.current?.focus(); }
      else if (action === 'open-menu') { if (activeConversation) conversationMenuTriggerRef.current?.focus(); }
      else if (action === 'focus-last') { lastMessageElement()?.focus?.(); }
      else if (action === 'next-conversation') stepVisibleConversation(1);
      else if (action === 'previous-conversation') stepVisibleConversation(-1);
    }
    window.addEventListener('keydown', handleShortcut);
    return () => { window.removeEventListener('keydown', handleShortcut); window.clearTimeout(shortcutTimerRef.current); };
  }, [activeView, activeId, searchTerm, dialogOpen, editOpen, shortcutsOpen, confirm, pickerOpen, settingsOpen, formatOpen, linkOpen, threadRootId, headerPanel, inChatSearchOpen, shortcutsEnabled, visibleConversations, activeConversation, attachMenuOpen, forwarding, linkFallback, eventOpen]);

  async function createConversation(event) {
    event.preventDefault(); if (createBusy) return;
    setCreateBusy(true); setCreateError('');
    try {
      if (personalChat) {
        const titles = ['en', 'hi', 'bn'].map(language => workspaceAppsCopy(language)('Notes to self'));
        const id = await openPersonalSpace(client, account?.id, ctx?.workspaceId, t('Notes to self'), titles);
        if (!id) throw Error(t('Conversation could not be created.'));
        await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] });
        setDialogOpen(false); openConversation(id);
        return;
      }
      const emails = selectedContacts.map(contact => contact.email).filter(Boolean);
      if (newMode === 'space' && !newTitle.trim()) throw Error(t('Enter a space name.'));
      if (newMode === 'chat' && !emails.length) throw Error(t('Choose at least one person.'));
      const payload = newMode === 'space'
        ? { kind: 'group', title: newTitle.trim(), memberEmails: emails }
        : { kind: emails.length > 1 ? 'group' : 'direct', title: '', memberEmails: emails };
      const result = await client.createConversation(payload);
      await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] });
      setDialogOpen(false); setSelectedContacts([]); setNewTitle(''); setContactSearch('');
      openConversation(result.conversation.id);
    } catch (cause) { setCreateError(cause?.message || t('Conversation could not be created.')); } finally { setCreateBusy(false); }
  }

  function toggleContact(contact) {
    setSelectedContacts(previous => previous.some(row => row.uid === contact.uid) ? previous.filter(row => row.uid !== contact.uid) : [...previous, contact]);
  }
  function removeContact(uid) { setSelectedContacts(previous => previous.filter(row => row.uid !== uid)); }

  async function send(event) {
    event.preventDefault(); if (!activeId || sending || uploading || (!draft.trim() && !attachments.length)) return;
    if (!online) { setSendError(t('Reconnect to send messages.')); return; }
    if (!attachments.length && !quote && parseMeetCommand(draft)) {
      if (meetingBusy) return;
      updateDraft(''); setSendError(''); setMentionState(null); setFormatOpen(false); setLinkOpen(false);
      await createVideoMeeting();
      return;
    }
    setSending(true); setSendError('');
    try {
      const body = buildQuotedMessageBody(quote, draft.trim());
      const attachmentIds = attachments.map(item => item.id);
      const payload = { body, replyToId: null, attachmentItemId: attachmentIds[0] || null };
      if (attachmentIds.length > 1) payload.attachmentItemIds = attachmentIds;
      await client.sendMessage(activeId, payload);
      setDraft(''); setQuote(null); setAttachments([]); setUploadError(''); setMentionState(null); setFormatOpen(false); setLinkOpen(false);
      const nextDrafts = { ...draftsRef.current }; delete nextDrafts[activeId];
      draftsRef.current = nextDrafts; setDrafts(nextDrafts);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }),
      ]);
    } catch (cause) { setSendError(cause?.message || t('Message could not be sent.')); } finally { setSending(false); }
  }

  function addAttachment(file) {
    const limit = clientFeatures.multiAttachments ? MAX_ATTACHMENTS : 1;
    setAttachments(previous => {
      if (!file?.id) return previous;
      if (!clientFeatures.multiAttachments) return [file];
      if (previous.some(item => item.id === file.id)) return previous;
      if (previous.length >= limit) { setNotice(t('You can attach up to {count} files.', { count: limit })); return previous; }
      return [...previous, file];
    });
  }
  async function handleFilePick(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selected.length || !online) return;
    const limit = clientFeatures.multiAttachments ? MAX_ATTACHMENTS : 1;
    const slots = Math.max(0, limit - attachments.length);
    if (selected.length > slots) setNotice(t('You can attach up to {count} files.', { count: limit }));
    const queue = selected.slice(0, slots);
    if (!queue.length) return;
    setUploading(true); setUploadError('');
    try {
      for (const file of queue) {
        try {
          const result = await filesClient.upload(file, {});
          const item = result?.item;
          if (item?.id) addAttachment({ id: item.id, name: item.name, kind: item.kind, mimeType: item.mimeType, sizeBytes: item.sizeBytes });
        } catch { setUploadError(t('File could not be uploaded.')); break; }
      }
    } finally { setUploading(false); }
  }

  async function saveEdit(message) {
    if (!editBody.trim()) return;
    try {
      await client.editMessage(message.id, editBody.trim()); setEditingId(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId] }),
      ]);
    } catch (cause) { setNotice(cause?.message || t('Message could not be updated.')); }
  }
  async function deleteMessage(message) {
    try {
      await client.deleteMessage(message.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'pinned', activeId] }),
      ]);
    } catch (cause) { setNotice(cause?.message || t('Message could not be deleted.')); }
  }
  async function react(message, emoji) {
    try {
      await client.toggleReaction(message.id, emoji); setReactingId(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId] }),
      ]);
    } catch (cause) { setNotice(cause?.message || t('Reaction could not be saved.')); }
  }
  async function report(message) {
    try {
      await client.reportMessage(message.id, reportReason, reportNote.trim());
      setReportingId(null); setReportNote('');
      setNotice(t('Report submitted. A moderator can review it.'));
    } catch (cause) { setNotice(cause?.message || t('Report could not be submitted.')); }
  }
  async function toggleMessageStar(message) {
    try {
      await client.starMessage(message.id, !message.starred);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'starred'] }),
      ]);
      setNotice(t(message.starred ? 'Removed from starred' : 'Added to starred'));
    } catch (cause) { setNotice(cause?.message || t('Message could not be updated.')); }
  }
  async function toggleMessagePin(message) {
    try {
      await client.pinMessage(message.id, !message.pinned);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'pinned', activeId] }),
      ]);
      setNotice(t(message.pinned ? 'Message unpinned' : 'Message pinned'));
    } catch (cause) { setNotice(cause?.message || t('Message could not be updated.')); }
  }
  async function toggleThreadFollow() {
    if (!threadRootId || !clientFeatures.threadFollow) return;
    try {
      await client.followMessageThread(threadRootId, !thread.following);
      await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId, threadRootId] });
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  async function forwardToConversation(target) {
    if (!forwarding || forwardBusy) return;
    setForwardBusy(true); setForwardError('');
    try {
      await client.forwardMessage(forwarding.id, target.id);
      const targetId = target.id;
      setForwarding(null); setForwardSearch('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', targetId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', targetId] }),
      ]);
      setNotice(t('Message forwarded'));
    } catch (cause) { setForwardError(cause?.message || t('Message could not be forwarded.')); } finally { setForwardBusy(false); }
  }
  async function refreshConversationQueries() {
    await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] });
  }
  async function toggleMute(conversation = activeConversation) {
    if (!conversation) return;
    try {
      await client.muteConversation(conversation.id, !conversation.muted);
      await refreshConversationQueries();
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  async function updateConversationPrefs(conversation, fields, okayMessage) {
    if (!conversation) return;
    try {
      await client.updateConversation(conversation.id, fields);
      await refreshConversationQueries();
      if (okayMessage) setNotice(t(okayMessage));
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  async function togglePinConversation(conversation) {
    await updateConversationPrefs(conversation, { pinned: !conversation.pinned }, conversation.pinned ? 'Conversation unpinned' : 'Conversation pinned');
  }
  async function setNotificationLevel(conversation, level) {
    await updateConversationPrefs(conversation, { notificationLevel: level }, 'Notification settings updated');
  }
  async function pauseNotifications(conversation, minutes) {
    if (minutes === null) {
      await updateConversationPrefs(conversation, { mutedUntil: null }, 'Notifications resumed');
      return;
    }
    const until = new Date(Date.now() + Number(minutes) * 60000).toISOString();
    await updateConversationPrefs(conversation, { mutedUntil: until }, 'Notifications paused');
  }
  async function hideConversation(conversation) {
    if (!conversation) return;
    try {
      await client.updateConversation(conversation.id, { hidden: true });
      await refreshConversationQueries();
      if (activeId === conversation.id) { pendingThreadRef.current = null; setParams({}); }
      setNotice(t('Conversation hidden'));
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  async function markReadConversation(conversation = activeConversation) {
    if (!conversation) return;
    try {
      await client.markConversationRead(conversation.id);
      await refreshConversationQueries();
      if (conversation.id === activeId) lastMarkedRef.current = messages[messages.length - 1]?.id || null;
      setNotice(t('Marked as read'));
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  async function markUnreadConversation(conversation = activeConversation, messageId = null) {
    if (!conversation || !clientFeatures.markUnread) return;
    try {
      await client.markConversationUnread(conversation.id, messageId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
      ]);
      setNotice(t('Marked as unread'));
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  async function leaveConversation(conversation = activeConversation) {
    if (!conversation) return;
    try {
      await client.leaveConversation(conversation.id);
      pendingThreadRef.current = null; setParams({});
      await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId] });
      setNotice(t(conversation.kind === 'direct' ? 'Conversation deleted' : 'You left the conversation.'));
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be left.')); }
  }
  async function copyLink(conversationId, messageId = null) {
    if (!conversationId) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('c', conversationId);
      if (messageId) url.searchParams.set('m', messageId); else url.searchParams.delete('m');
      url.searchParams.delete('popout');
      url.searchParams.delete('t');
      const value = url.toString();
      let copied = false;
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch {
        try {
          const field = document.createElement('textarea');
          field.value = value;
          field.setAttribute('readonly', '');
          field.style.position = 'fixed';
          field.style.opacity = '0';
          document.body.appendChild(field);
          field.select();
          copied = document.execCommand('copy');
          field.remove();
        } catch { copied = false; }
      }
      if (copied) setNotice(t('Link copied'));
      else setLinkFallback(value);
    } catch { setNotice(t('Link could not be copied.')); }
  }
  function conversationInviteeEmails() {
    const selfEmail = String(account?.email || '').toLowerCase();
    return [...new Set((activeConversation?.members || [])
      .map(member => String(member?.email || '').trim().toLowerCase())
      .filter(email => email && email !== selfEmail))];
  }
  async function createVideoMeeting() {
    if (!activeConversation || meetingBusy) return;
    if (!online) { setIntegrationBanner({ tone: 'error', message: t('Reconnect to send messages.') }); return; }
    if (typeof client.createMeeting !== 'function') {
      setIntegrationBanner({ tone: 'error', message: t('Meeting could not be created.') });
      return;
    }
    setMeetingBusy(true); setIntegrationBanner(null);
    let created = null;
    try {
      created = await client.createMeeting({
        title: activeName || t('New meeting'), scheduledAt: null, waitingRoom: false, inviteeEmails: conversationInviteeEmails(),
      });
    } catch (cause) {
      setIntegrationBanner({ tone: 'error', message: cause?.message || t('Meeting could not be created.') });
      setMeetingBusy(false);
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'meetings'] });
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const link = origin ? meetingInviteLink(origin, created) : '';
      if (!link) throw Error(t('Meeting could not be created.'));
      const body = meetingInviteText(created, link, { title: t('Meeting link'), codeLabel: t('Code') });
      await client.sendMessage(activeId, { body, replyToId: null, attachmentItemId: null });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }),
      ]);
      setIntegrationBanner({ tone: 'success', message: t('Meeting created'), to: meetingJoinPath(created), linkLabel: t('Join meeting') });
      setNotice(t('Meeting created'));
    } catch (cause) {
      setIntegrationBanner({
        tone: 'error', message: cause?.message || t('Message could not be sent.'),
        ...(created?.id ? { to: meetingJoinPath(created), linkLabel: t('Join meeting') } : {}),
      });
    } finally { setMeetingBusy(false); }
  }
  function openEventDialog() {
    if (!activeConversation) return;
    const range = nextHourRange(new Date());
    setEventTitle(activeName || t('New event'));
    setEventStart(dateTimeInputValue(range.start));
    setEventEnd(dateTimeInputValue(range.end));
    setEventGuests(conversationInviteeEmails().join(', '));
    setEventDescription('');
    setEventAddMeeting(typeof client.createMeeting === 'function');
    setEventError('');
    setEventOpen(true);
  }
  async function createCalendarEvent(event) {
    event?.preventDefault?.();
    if (!activeConversation || eventBusy) return;
    if (!online) { setEventError(t('Reconnect to send messages.')); return; }
    const title = eventTitle.trim();
    if (!title) { setEventError(t('Add a meeting title.')); return; }
    const startsAt = parseDateTimeInputValue(eventStart);
    const endsAt = parseDateTimeInputValue(eventEnd);
    if (!startsAt || !endsAt || endsAt <= startsAt) { setEventError(t('Choose a valid start and end time.')); return; }
    const guests = parseGuestEmails(eventGuests);
    if (guests.invalid.length) { setEventError(t('Enter valid email addresses.')); return; }
    const needsMeeting = Boolean(eventAddMeeting);
    if (typeof (needsMeeting ? client.createMeeting : client.createEvent) !== 'function') { setEventError(t('Event could not be saved.')); return; }
    setEventBusy(true); setEventError('');
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      let calendarTarget = null;
      if (needsMeeting) {
        // One transaction creates the Calendar event and its linked Meet room so
        // neither side is left orphaned when the other half fails.
        const created = await client.createMeeting({
          title, scheduledAt: startsAt.toISOString(), waitingRoom: false, inviteeEmails: guests.emails,
          calendarEvent: {
            title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(),
            timezone: meetingTimeZone(locale) || 'UTC', description: eventDescription.trim(), location: '',
            attendeeEmails: guests.emails, allDay: false, origin,
          },
        });
        void queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'meetings'] });
        calendarTarget = created?.event || created;
      } else {
        calendarTarget = await client.createEvent({
          title, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(),
          timezone: meetingTimeZone(locale) || 'UTC',
          description: eventDescription.trim(), location: '',
          attendeeEmails: guests.emails, allDay: false,
        });
      }
      setEventOpen(false); setEventError('');
      setIntegrationBanner({
        tone: 'success', message: t('Event created'),
        to: calendarEventPath(calendarTarget, startsAt.toISOString()), linkLabel: t('Open in Calendar'),
      });
      setNotice(t('Event created'));
    } catch (cause) {
      setEventError(cause?.message || t('Event could not be saved.'));
    } finally { setEventBusy(false); }
  }
  function openEditConversation(conversation = activeConversation) {
    if (!conversation) return;
    if (conversation.id !== activeId) openConversation(conversation.id);
    setEditError(''); setEditTitle(conversation.title || ''); setEditDescription(conversation.description || ''); setEditOpen(true);
  }
  async function saveConversation(event) {
    event.preventDefault(); if (!activeConversation || editBusy) return;
    if (!editTitle.trim()) { setEditError(t('Enter a conversation name.')); return; }
    setEditBusy(true); setEditError('');
    try {
      await client.updateConversation(activeConversation.id, { title: editTitle.trim(), description: editDescription.trim() });
      await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId] });
      setEditOpen(false); setNotice(t('Conversation updated'));
    } catch { setEditError(t('Conversation could not be updated.')); } finally { setEditBusy(false); }
  }
  async function confirmRemoval() {
    if (!confirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      if (confirm.kind === 'leave') await leaveConversation(confirm.conversation || activeConversation);
      else if (confirm.kind === 'delete-conversation') await leaveConversation(confirm.conversation || activeConversation);
      else await deleteMessage(confirm.message);
      setConfirm(null);
    } finally { setConfirmBusy(false); }
  }
  function closeThread() {
    if (threadSending) return;
    pendingThreadRef.current = null;
    setThreadError(''); setThreadRootId(null); setThreadDraft('');
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete('t');
      return next;
    }, { replace: true });
  }
  function beginQuote(message) {
    const mine = message.authorUid === account?.id;
    setQuote({ id: message.id, authorName: mine ? t('You') : personDisplayName({ displayName: message.authorName, email: message.authorEmail }, t('Member')), body: message.body || '' });
    setReactingId(null); setReportingId(null); setFormatOpen(false);
    requestAnimationFrame(() => composerRef.current?.focus());
  }
  function openLinkForm() {
    const field = composerRef.current;
    const start = field?.selectionStart ?? draft.length;
    const end = field?.selectionEnd ?? draft.length;
    linkRangeRef.current = { start, end };
    setLinkLabel(draft.slice(start, end).trim()); setLinkUrl(''); setLinkError(''); setLinkOpen(true); setFormatOpen(false);
    requestAnimationFrame(() => linkUrlRef.current?.focus());
  }
  function updateDraft(next) {
    setDraft(next);
    if (!activeId) return;
    const value = next.trim() ? next : '';
    const previous = draftsRef.current[activeId] || '';
    if (previous === value) return;
    const nextDrafts = { ...draftsRef.current };
    if (value) nextDrafts[activeId] = value; else delete nextDrafts[activeId];
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
  }
  function applyFormat(format) {
    if (format === 'link') { openLinkForm(); return; }
    const field = composerRef.current; if (!field) { setFormatOpen(false); return; }
    const result = applyMessageFormat(draft, field.selectionStart, field.selectionEnd, format);
    updateDraft(result.text); setMentionState(null); setFormatOpen(false);
    requestAnimationFrame(() => { const next = composerRef.current; if (next) { next.focus(); next.setSelectionRange(result.selectionStart, result.selectionEnd); } });
  }
  function closeLinkForm() { setLinkOpen(false); setLinkUrl(''); setLinkLabel(''); setLinkError(''); composerRef.current?.focus(); }
  function submitLink(event) {
    event?.preventDefault?.();
    const range = linkRangeRef.current || { start: draft.length, end: draft.length };
    const result = formatMessageLink(draft, range.start, range.end, linkUrl, linkLabel);
    if (result.error) { setLinkError(t('Only http, https and mailto links are allowed.')); return; }
    updateDraft(result.text); setLinkOpen(false); setLinkUrl(''); setLinkLabel(''); setLinkError(''); setMentionState(null);
    requestAnimationFrame(() => { const next = composerRef.current; if (next) { next.focus(); next.setSelectionRange(result.selectionStart, result.selectionEnd); } });
  }
  function updateMention(text, caret) {
    const query = mentionQueryAt(text, caret);
    if (!query || !activeConversation?.members?.some(member => member?.email)) { setMentionState(null); setMentionIndex(0); return; }
    setMentionState(query); setMentionIndex(0);
  }
  function chooseMention(member) {
    const range = mentionState || { start: draft.length, end: draft.length };
    const result = insertMention(draft, range, member?.email);
    updateDraft(result.text); setMentionState(null); setMentionIndex(0);
    requestAnimationFrame(() => { const field = composerRef.current; if (field) { field.focus(); field.setSelectionRange(result.caret, result.caret); } });
  }
  function onComposerKeyDown(event) {
    if (sending) return;
    if (mentionOptions.length) {
      if (event.key === 'ArrowDown') { event.preventDefault(); setMentionIndex(index => (index + 1) % mentionOptions.length); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); setMentionIndex(index => (index - 1 + mentionOptions.length) % mentionOptions.length); return; }
      if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); chooseMention(mentionOptions[Math.min(mentionIndex, mentionOptions.length - 1)]); return; }
      if (event.key === 'Escape') { event.preventDefault(); setMentionState(null); return; }
    }
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      const code = event.code || '';
      if (key === 'b') { event.preventDefault(); applyFormat('bold'); return; }
      if (key === 'i') { event.preventDefault(); applyFormat('italic'); return; }
      if (key === 'e') { event.preventDefault(); applyFormat('code'); return; }
      if (key === 'k') { event.preventDefault(); openLinkForm(); return; }
      if (event.shiftKey && (key === 'x' || code === 'KeyX')) { event.preventDefault(); applyFormat('strike'); return; }
      if (event.shiftKey && (key === '7' || key === '&' || code === 'Digit7')) { event.preventDefault(); applyFormat('number'); return; }
      if (event.shiftKey && (key === '8' || key === '*' || code === 'Digit8')) { event.preventDefault(); applyFormat('bullet'); return; }
    }
    if (event.key === 'Escape') {
      if (formatOpen) { event.preventDefault(); setFormatOpen(false); return; }
      if (linkOpen) { event.preventDefault(); closeLinkForm(); return; }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); void send(event); }
  }
  async function loadOlderMessages() {
    const node = threadRef.current;
    if (!node || !threadQuery.hasNextPage || threadQuery.isFetchingNextPage) return;
    scrollAnchorRef.current = { height: node.scrollHeight, top: node.scrollTop };
    try { await threadQuery.fetchNextPage(); }
    catch { scrollAnchorRef.current = null; setNotice(t('Messages could not be loaded.')); }
  }
  function onThreadScroll() {
    const node = threadRef.current; if (!node) return;
    stickRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 120;
  }
  async function sendThreadReply(event) {
    event.preventDefault(); if (!activeId || !threadRootId || threadSending || !threadDraft.trim()) return;
    if (!online) { setThreadError(t('Reconnect to send messages.')); return; }
    setThreadError(''); setThreadSending(true);
    try {
      await client.sendMessage(activeId, { body: threadDraft.trim(), replyToId: threadRootId, attachmentItemId: null });
      setThreadDraft('');
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread-data', activeId, threadRootId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }),
      ]);
    } catch (cause) { setThreadError(cause?.message || t('Message could not be sent.')); } finally { setThreadSending(false); }
  }
  async function openAttachment(message, attachment = messageAttachmentList(message)[0] || message.attachment) {
    if (!attachment?.id) return;
    const route = nativeRoutes[attachment.kind];
    if (route) { navigate(route + '?item=' + encodeURIComponent(attachment.id)); return; }
    try {
      const { blob } = await filesClient.content(attachment.id, { download: true });
      downloadBlob(blob, attachment.name || 'attachment');
    } catch { setNotice(t('Attachment is unavailable.')); }
  }
  function previewFor(conversation) {
    const storedDraft = String(drafts[conversation.id] || '').trim();
    if (storedDraft && conversation.id !== activeId) return `${t('Draft')}: ${messagePreview(storedDraft, 120)}`;
    if (storedDraft && conversation.id === activeId && !conversation.lastMessage) return `${t('Draft')}: ${messagePreview(storedDraft, 120)}`;
    const last = conversation.lastMessage;
    if (!last) return t('No messages yet');
    if (last.deleted) return t('Message deleted');
    const body = messagePreview(last.body, 140) || (last.attachment ? t('Attachment') : '');
    const text = body || t('No messages yet');
    return last.authorUid === account?.id ? `${t('You')}: ${text}` : text;
  }
  async function enableNotifications() {
    if (typeof Notification === 'undefined') { setNotificationPermission('unsupported'); return; }
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      if (result === 'granted') { setDesktopNotifications(true); setNotice(t('Desktop notifications enabled')); }
      else if (result === 'denied') setNotice(t('Notifications are blocked in this browser.'));
    } catch { setNotice(t('Notifications are blocked in this browser.')); }
  }
  function conversationRow(conversation, compact = false) {
    const peer = displayPeer(conversation);
    const name = displayConversationName(conversation, peer);
    const count = Number(conversation.unreadCount) || 0;
    const row = <button type="button" className={compact ? 'chat-direct-row' : 'chat-conversation-row'} aria-current={activeId === conversation.id ? 'page' : undefined}
      data-kind={conversation.kind} data-unread={count > 0 || undefined} onClick={() => openConversation(conversation.id)}>
      <Avatar name={name} seed={peer.email || conversation.title || name} photoURL={peer.photoURL} className={compact ? 'chat-direct-avatar' : 'chat-row-avatar'} />
      {compact ? <>
        <span className="chat-direct-name">{name}</span>
        {conversation.pinned && <Pin size={13} className="chat-pinned-indicator" aria-label={t('Pinned conversation')} />}
        {conversation.muted && <VolumeX size={13} className="chat-muted-indicator" aria-label={t('Muted')} />}
        {count > 0 && (count > 1 ? <span className="chat-unread-count" aria-label={t('{count} unread', { count })}>{count}</span> : <span className="chat-unread-dot" aria-label={t('{count} unread', { count })} />)}
      </> : <>
        <span className="chat-row-copy">
          <span className="chat-row-top">
            <strong title={peer.email || conversation.title || name}>{name}</strong>
            {conversation.lastMessage && <RowTime value={conversation.lastMessage.createdAt} locale={locale} />}
          </span>
          <span className="chat-row-preview">{previewFor(conversation)}</span>
        </span>
        <span className="chat-row-indicators">
          {count > 0 && (count > 1 ? <span className="chat-unread-count" aria-label={t('{count} unread', { count })}>{count}</span> : <span className="chat-unread-dot" aria-label={t('{count} unread', { count })} />)}
          {conversation.pinned && <Pin size={13} className="chat-pinned-indicator" aria-label={t('Pinned conversation')} />}
          {conversation.muted && <VolumeX size={14} aria-label={t('Muted')} />}
        </span>
      </>}
    </button>;
    return <div key={conversation.id} className={compact ? 'chat-side-item' : 'chat-conversation-item'}>
      {row}
      <div className="chat-row-hover-actions">
        <button type="button" className="apps-icon-btn chat-row-action" aria-label={t('Open in a pop-up')} title={t('Open in a pop-up')} onClick={event => { event.stopPropagation(); openPopout(conversation.id); }}><ExternalLink size={16} aria-hidden="true" /></button>
        <ConversationOptionsMenu conversation={conversation} label={t('Options')} locale={locale}
          t={t} clientFeatures={clientFeatures} canEdit={conversation.id === activeId && canEditConversation}
          onMarkRead={markReadConversation} onMarkUnread={markUnreadConversation} onTogglePin={togglePinConversation} onToggleMute={toggleMute}
          onSetNotificationLevel={setNotificationLevel} onPauseNotifications={pauseNotifications} onCopyLink={copyLink}
          onEdit={openEditConversation} onHide={hideConversation} onOpenPopout={openPopout}
          onDeleteOrLeave={target => setConfirm({ kind: target.kind === 'direct' ? 'delete-conversation' : 'leave', conversation: target })} />
      </div>
    </div>;
  }

  const pinnedList = (() => {
    if (pinnedQuery.data?.messages?.length) return pinnedQuery.data.messages;
    return messages.filter(message => message.pinned);
  })();
  const linkOrigin = typeof window === 'undefined' ? '' : window.location.origin;
  const activePreviewLink = linkPreviews ? linkPreviewFromText(draft, linkOrigin) : null;

  return <div className={`v-page v-apps-page v-apps-editor-page v-messages-page chat-page${isPopout ? ' chat-popout' : ''}`} lang={locale}
    data-chat-theme={chatMode} data-chat-density={density} data-live-markdown={liveMarkdown ? 'true' : 'false'}
    data-link-previews={linkPreviews ? 'true' : 'false'} data-popout={isPopout ? 'true' : undefined}>
    <header className="chat-topbar">
      <div className="chat-topbar-left">
        <button type="button" className="chat-icon-btn" aria-label={t('Chat navigation')} title={t('Chat navigation')} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(open => !open)}>
          <span className="chat-hamburger" aria-hidden="true"><span /><span /><span /></span>
        </button>
      </div>
      <form className="chat-topbar-search" role="search" onSubmit={submitSearch}>
        <span className="chat-search-leading" aria-hidden="true"><Search size={17} strokeWidth={2} /></span>
        <input ref={searchInputRef} type="search" value={searchInput} onChange={event => { const value = event.target.value; setSearchInput(value); if (!value) setSearchTerm(''); }}
          onKeyDown={event => { if (event.key === 'Escape') { clearSearch(); event.currentTarget.blur(); } }}
          placeholder={t('Search messages')} aria-label={t('Search messages')} autoComplete="off"
          title={t('Search filters')} />
        {searchInput && <button type="button" className="chat-icon-btn chat-search-clear" aria-label={t('Clear search')} title={t('Clear search')} onClick={clearSearch}><X size={17} aria-hidden="true" /></button>}
      </form>
      <div className="chat-topbar-actions">
        <button type="button" className="chat-icon-btn" aria-label={t('Settings')} title={t('Settings')} onClick={() => setSettingsOpen(true)}><Settings size={20} aria-hidden="true" /></button>
      </div>
    </header>
    <div className="chat-shell">
      <nav ref={sidebarRef} tabIndex={-1} className="chat-sidebar" aria-label={t('Chat navigation')} data-open={sidebarOpen ? 'true' : 'false'}>
        <ProductAction variant="secondary" className="chat-new-chat-btn" onClick={() => openNewChat('chat')}>
          <MessageSquarePlus size={19} aria-hidden="true" /><span>{t('New chat')}</span>
        </ProductAction>
        <section className="chat-side-section">
          <button type="button" className="chat-section-head" aria-expanded={expandedSections.shortcuts} onClick={() => toggleSection('shortcuts')}>
            {expandedSections.shortcuts ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            <span>{t('Shortcuts')}</span>
          </button>
          {expandedSections.shortcuts && <div className="chat-section-items">
            <button type="button" className="chat-nav-item" aria-current={activeView === 'home' && !searchTerm ? 'page' : undefined} onClick={() => selectView('home')}>
              <MessageSquare size={18} aria-hidden="true" /><span>{t('Home')}</span>
            </button>
            <button type="button" className="chat-nav-item" data-unread={mentionUnread > 0 || undefined} aria-current={activeView === 'mentions' && !searchTerm ? 'page' : undefined} onClick={() => selectView('mentions')}>
              <span className="chat-mention-glyph" aria-hidden="true">@</span><span>{t('Mentions')}</span>
              {mentionUnread > 0 && <span className="chat-nav-count" aria-label={t('{count} unread', { count: mentionUnread })}>{mentionUnread > 99 ? '99+' : mentionUnread}</span>}
            </button>
            <button type="button" className="chat-nav-item" aria-current={activeView === 'starred' && !searchTerm ? 'page' : undefined} onClick={() => selectView('starred')}>
              <Star size={18} aria-hidden="true" /><span>{t('Starred')}</span>
            </button>
          </div>}
        </section>
        {meetingsSupported && <section className="chat-side-section chat-meetings-section">
          <button type="button" className="chat-section-head" aria-expanded={expandedSections.meetings} onClick={() => toggleSection('meetings')}>
            {expandedSections.meetings ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
            <span>{t('Meetings')}</span>
          </button>
          {expandedSections.meetings && <div className="chat-section-items">
            {meetingsQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={2} />}
            {meetingsQuery.isError && <button type="button" className="chat-show-all" onClick={() => meetingsQuery.refetch()}>{t('Try again')}</button>}
            {meetingsQuery.isSuccess && !sidebarMeetings.length && <p className="chat-side-empty">{t('No meetings yet')}</p>}
            {sidebarMeetings.map(meeting => <button key={meeting.id} type="button" className="chat-nav-item chat-meeting-item"
              title={meeting.title || t('Meeting')} onClick={() => navigate(meetingJoinPath(meeting))}>
              <Video size={17} aria-hidden="true" />
              <span className="chat-meeting-copy">
                <strong>{meeting.title || t('Meeting')}</strong>
                <em>{meeting.scheduledAt ? messageTime(meeting.scheduledAt, locale) : (meeting.status === 'active' ? t('Meet now') : t('Scheduled'))}</em>
              </span>
              <span className="chat-meeting-state">{meeting.status === 'active' ? t('In the meeting') : t('Join')}</span>
            </button>)}
            {meetingsQuery.isSuccess && sidebarMeetings.length > 0 && <button type="button" className="chat-show-all" onClick={() => navigate('/dashboard/meetings')}>
              <span>{t('Open')}</span><ChevronRight size={14} aria-hidden="true" />
            </button>}
          </div>}
        </section>}
        <section className="chat-side-section">
          <div className="chat-section-row">
            <button type="button" className="chat-section-head" aria-expanded={expandedSections.spaces} onClick={() => toggleSection('spaces')}>
              {expandedSections.spaces ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
              <span>{t('Spaces')}</span>
            </button>
            <button type="button" role="switch" aria-checked={sectionUnread.spaces} className="chat-section-filter" aria-label={t('Toggle unread filter')} title={t('Toggle unread filter')} onClick={() => toggleSectionUnread('spaces')}>
              <span className="chat-section-switch-track" aria-hidden="true" />
            </button>
          </div>
          {expandedSections.spaces && <div className="chat-section-items" ref={spacesSectionRef} tabIndex={-1}>
            {conversationsQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={2} />}
            {conversationsQuery.isSuccess && !spacesConversations.length && <p className="chat-side-empty">{t('No spaces yet.')}</p>}
            {visibleSpacesConversations.map(conversation => conversationRow(conversation, true))}
            {spacesConversations.length > SPACES_PREVIEW_LIMIT && <button type="button" className="chat-show-all" title={t('Click to show all')} aria-label={t('Click to show all')} onClick={() => toggleSectionAll('spaces')}>
              <ChevronsUpDown size={15} aria-hidden="true" /><span>{t(showAllSpaces ? 'Show less' : 'Show all')}</span>
            </button>}
          </div>}
        </section>
        <section className="chat-side-section" ref={directSectionRef} tabIndex={-1}>
          <div className="chat-section-row">
            <button type="button" className="chat-section-head" aria-expanded={expandedSections.direct} onClick={() => toggleSection('direct')}>
              {expandedSections.direct ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
              <span>{t('Direct messages')}</span>
            </button>
            <button type="button" role="switch" aria-checked={sectionUnread.direct} className="chat-section-filter" aria-label={t('Toggle unread filter')} title={t('Toggle unread filter')} onClick={() => toggleSectionUnread('direct')}>
              <span className="chat-section-switch-track" aria-hidden="true" />
            </button>
          </div>
          {expandedSections.direct && <div className="chat-section-items">
            {conversationsQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={3} />}
            {conversationsQuery.isSuccess && !directConversations.length && <p className="chat-side-empty">{t('No direct messages yet.')}</p>}
            {visibleDirectConversations.map(conversation => conversationRow(conversation, true))}
            {directConversations.length > DIRECT_PREVIEW_LIMIT && <button type="button" className="chat-show-all" title={t('Click to show all')} aria-label={t('Click to show all')} onClick={() => toggleSectionAll('direct')}>
              <ChevronsUpDown size={15} aria-hidden="true" /><span>{t(showAllDirect ? 'Show less' : 'Show all')}</span>
            </button>}
          </div>}
        </section>
      </nav>
      <div className="chat-content">
        {!online && <div className="chat-offline" role="status"><VolumeX size={15} aria-hidden="true" /><span>{t('Reconnect to send messages.')}</span></div>}
        {notice && <div className="sr-only" role="status" aria-live="polite">{notice}</div>}
        {searchTerm ? <section className="chat-view-page chat-search-view" aria-label={t('Search results')}>
          <header className="chat-view-head">
            <h1>{t('Search results')}</h1>
            <button type="button" className="chat-icon-btn" aria-label={t('Clear search')} title={t('Clear search')} onClick={clearSearch}><X size={19} aria-hidden="true" /></button>
          </header>
          {clientFeatures.searchFilters && <div className="chat-search-filters">
            <span>{t('Search filters')}:</span>
            <code>from:</code><code>in:</code><code>has:attachment</code><code>before:</code><code>after:</code>
          </div>}
          {clientFeatures.searchFilters && (searchParsed.from.length > 0 || searchParsed.in.length > 0 || searchParsed.hasAttachment || searchParsed.before || searchParsed.after) && <ul className="chat-search-filter-chips" aria-label={t('Search filters')}>
            {searchParsed.from.map(value => <li key={'from-' + value}><strong>{t('From')}</strong> {value}</li>)}
            {searchParsed.in.map(value => <li key={'in-' + value}><strong>{t('In')}</strong> {value}</li>)}
            {searchParsed.hasAttachment && <li><strong>{t('Has attachment')}</strong></li>}
            {searchParsed.before && <li><strong>{t('Before')}</strong> {searchParsed.before}</li>}
            {searchParsed.after && <li><strong>{t('After')}</strong> {searchParsed.after}</li>}
          </ul>}
          {searchParsed.invalid && <p className="files-dialog-error" role="alert">{t(searchParsed.invalid)}</p>}
          {searchQuery.isPending && <WorkspaceSkeleton label={t('Searching…')} variant="compact" rows={4} />}
          {searchQuery.isError && <StateMessage tone="error" title={t('Search failed.')}><ProductAction onClick={() => searchQuery.refetch()}>{t('Try again')}</ProductAction></StateMessage>}
          {searchQuery.isSuccess && <SearchResultsList results={(searchQuery.data?.results || []).map(result => ({ ...result, query: searchParsed.terms || '' }))} conversations={conversations} accountId={account?.id} locale={locale} t={t} onOpen={openSearchResult} />}
        </section> : activeView === 'mentions' ? <section className="chat-view-page chat-mentions-view" aria-label={t('Mentions')}>
          <header className="chat-view-head"><h1>{t('Mentions')}</h1></header>
          {!account?.email && <StateMessage title={t('Mentions')} detail={t('Mentions aren’t available without an account email.')} icon={MessageSquare} />}
          {account?.email && mentionsQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={4} />}
          {account?.email && mentionsQuery.isError && <StateMessage tone="error" title={t('Search failed.')}><ProductAction onClick={() => mentionsQuery.refetch()}>{t('Try again')}</ProductAction></StateMessage>}
          {account?.email && mentionsQuery.isSuccess && <SearchResultsList results={(mentionsQuery.data?.results || []).map(result => ({ ...result, query: mentionsQuery.data?.query || ('@' + account.email) }))} conversations={conversations} accountId={account?.id} locale={locale} t={t} onOpen={openSearchResult} />}
        </section> : activeView === 'starred' ? <section className="chat-view-page chat-starred-view" aria-label={t('Starred')}>
          <header className="chat-view-head"><h1>{t('Starred')}</h1></header>
          {!clientFeatures.messageStars && <StateMessage title={t('Starred')} detail={t('Starred messages aren’t available in this workspace yet.')} icon={Star} />}
          {clientFeatures.messageStars && starredQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={4} />}
          {clientFeatures.messageStars && starredQuery.isError && <StateMessage tone="error" title={t('Messages could not be loaded.')}><ProductAction onClick={() => starredQuery.refetch()}>{t('Try again')}</ProductAction></StateMessage>}
          {clientFeatures.messageStars && starredQuery.isSuccess && <SearchResultsList results={starredQuery.data?.results || []} conversations={conversations} accountId={account?.id} locale={locale} t={t} onOpen={openSearchResult} />}
        </section> : <div className={`chat-home-grid ${showConversationPane ? '' : 'no-split'} ${(activeConversation || activeId) ? 'has-active' : ''}`}>
          <h1 className="sr-only">{t('Messages')}</h1>
          <section className="chat-list-card" aria-label={t('Conversations')} tabIndex={-1} ref={homeListRef}>
            {conversations.length > 0 && <header className="chat-list-head">
              <h2>{t('Earlier')}</h2>
              <div className="chat-list-controls">
                <label className="chat-switch">
                  <span>{t('Unread')}</span>
                  <input type="checkbox" role="switch" checked={unreadOnly} onChange={event => setUnreadOnly(event.target.checked)} />
                  <span className="chat-switch-track" aria-hidden="true" />
                </label>
                <button type="button" className="chat-thread-toggle" aria-pressed={threadsOnly} onClick={() => setThreadsOnly(open => !open)}>
                  <MessagesSquare size={16} aria-hidden="true" /><span>{t('Thread')}</span>
                </button>
              </div>
            </header>}
            <div className="chat-list-body">
              {conversationsQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} rows={4} />}
              {conversationsQuery.isError && <StateMessage tone="error" title={t('Messages could not be loaded.')}><ProductAction onClick={() => conversationsQuery.refetch()}>{t('Try again')}</ProductAction></StateMessage>}
              {conversationsQuery.isSuccess && !conversations.length && <StateMessage illustration="messages" title={t('No conversations yet')} detail={t('Chat with people in this workspace or save messages for yourself.')} icon={MessageSquare}>
                {!sidebarOpen && <ProductAction variant="primary" onClick={() => openNewChat('chat')}>
                  <MessageSquarePlus size={18} aria-hidden="true" />{t('New chat')}
                </ProductAction>}
              </StateMessage>}
              {conversationsQuery.isSuccess && conversations.length > 0 && !visibleConversations.length && <StateMessage title={t('No conversations match this view.')} icon={MessageSquare} />}
              {visibleConversations.length > 0 && <ul className="chat-conversations">
                {visibleConversations.map(conversation => conversationRow(conversation, false))}
              </ul>}
            </div>
          </section>
          {showConversationPane && <section className="chat-split-pane" aria-label={t('Conversation')}>
            {activeId && conversationsQuery.isSuccess && !activeConversation ? <div className="chat-empty-pane">
              <StateMessage tone="blocked" title={t('Conversation unavailable')} icon={MessageSquare}>
                <ProductAction onClick={() => { pendingThreadRef.current = null; setParams({}); }}>{t('Back to conversations')}</ProductAction>
              </StateMessage>
            </div> : activeConversation ? <div className={`chat-conversation-layout ${hasThread ? 'has-thread' : ''}`}>
              <section className="chat-conversation-pane" aria-label={t('Conversation')}>
                <header className="chat-conversation-head">
                  {isPopout
                    ? <button type="button" className="apps-icon-btn messages-back" onClick={() => window.close()} aria-label={t('Close window')} title={t('Close window')}><X size={19} aria-hidden="true" /></button>
                    : <button type="button" className="apps-icon-btn messages-back" onClick={() => { pendingThreadRef.current = null; setParams({}); }} aria-label={t('Back to conversations')} title={t('Back to conversations')}><ArrowLeft size={19} aria-hidden="true" /></button>}
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <button ref={conversationMenuTriggerRef} type="button" className="chat-conversation-title-btn" data-kind={activeConversation.kind} aria-label={t('Conversation actions')} title={t('Conversation actions')}>
                        <Avatar name={activeName} seed={activePeerEmail || activeConversation.title || activeName} photoURL={activePeer.photoURL} className="chat-conversation-avatar" />
                        <h2 dir="auto" title={activePeerEmail || activeConversation.title}>{activeName}</h2>
                        {activeConversation.pinned && <Pin size={14} className="chat-pinned-indicator" aria-label={t('Pinned conversation')} />}
                        <ChevronDown size={16} aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="messages-action-menu" landmarkLabel={t('Conversation actions')} lang={locale} align="start" collisionPadding={10} onCloseAutoFocus={restoreMenuFocus}>
                      <DropdownMenuItem onSelect={() => { setHeaderPanel('threads'); }}><MessagesSquare aria-hidden="true" />{t('Threads')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => { setHeaderPanel('shared'); }}><Paperclip aria-hidden="true" />{t('Shared')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => { setInChatSearchOpen(true); requestAnimationFrame(() => inlineSearchRef.current?.focus()); }}><Search aria-hidden="true" />{t('Search in this chat')}</DropdownMenuItem>
                      {clientFeatures.pinnedMessages && <DropdownMenuItem onSelect={() => { setHeaderPanel('pinned'); }}><Pin aria-hidden="true" />{t('Pinned messages')}</DropdownMenuItem>}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => void createVideoMeeting()}><Video aria-hidden="true" />{t('Add video meeting')}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={openEventDialog}><CalendarPlus aria-hidden="true" />{t('Create event')}</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <ConversationMenuItems conversation={activeConversation} t={t} clientFeatures={clientFeatures} canEdit={canEditConversation}
                        includePopout onOpenPopout={openPopout}
                        onMarkRead={markReadConversation} onMarkUnread={markUnreadConversation} onTogglePin={togglePinConversation} onToggleMute={toggleMute}
                        onSetNotificationLevel={setNotificationLevel} onPauseNotifications={pauseNotifications} onCopyLink={copyLink}
                        onEdit={openEditConversation} onHide={hideConversation}
                        onDeleteOrLeave={target => setConfirm({ kind: target.kind === 'direct' ? 'delete-conversation' : 'leave', conversation: target })} />
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <div className="chat-header-actions">
                    <button type="button" className="apps-icon-btn chat-header-icon" aria-label={t('Add video meeting')} title={t('Add video meeting')} disabled={meetingBusy || !online} aria-busy={meetingBusy || undefined} onClick={() => void createVideoMeeting()}><Video size={19} aria-hidden="true" /></button>
                    <button type="button" className="apps-icon-btn chat-header-icon" aria-label={t('Search in this chat')} title={t('Search in this chat')} aria-pressed={inChatSearchOpen} onClick={() => { setInChatSearchOpen(open => !open); if (!inChatSearchOpen) requestAnimationFrame(() => inlineSearchRef.current?.focus()); else setInChatQuery(''); }}><Search size={19} aria-hidden="true" /></button>
                    <button type="button" className="apps-icon-btn chat-header-icon" aria-label={t('Threads')} title={t('Threads')} aria-pressed={headerPanel === 'threads'} onClick={() => setHeaderPanel(panel => panel === 'threads' ? null : 'threads')}><MessagesSquare size={19} aria-hidden="true" /></button>
                    <button type="button" className="apps-icon-btn chat-header-icon" aria-label={t('Shared')} title={t('Shared')} aria-pressed={headerPanel === 'shared'} onClick={() => setHeaderPanel(panel => panel === 'shared' ? null : 'shared')}><Paperclip size={19} aria-hidden="true" /></button>
                  </div>
                </header>
                {lookupIssue && lookupIssue.key === lookupKey && <div className="messages-integration-banner" role="status">
                  <span className="messages-integration-text">{lookupIssue.action === 'limit'
                    ? t('This message may be further back.') : lookupIssue.action === 'error'
                      ? t('Messages could not be loaded.') : t('This message is unavailable.')}</span>
                  {lookupIssue.action === 'limit' && <ProductAction variant="quiet" busy={threadQuery.isFetchingNextPage}
                    onClick={() => void loadOlderMessages()}>{t('Load earlier messages')}</ProductAction>}
                  <button type="button" className="messages-integration-close" aria-label={t('Close')} onClick={() => {
                    messageLookup.current.done = true; setLookupIssue(null);
                  }}><X size={15} aria-hidden="true" /></button>
                </div>}
                {integrationBanner && <div className="messages-integration-banner" data-tone={integrationBanner.tone} role={integrationBanner.tone === 'error' ? 'alert' : 'status'}>
                  <span className="messages-integration-dot" aria-hidden="true" />
                  <span className="messages-integration-text">{integrationBanner.message}</span>
                  {integrationBanner.to && <Link className="messages-integration-link" to={integrationBanner.to} onClick={() => setIntegrationBanner(null)}>
                    {integrationBanner.linkLabel || t('Open')}<ChevronRight size={14} aria-hidden="true" />
                  </Link>}
                  <button type="button" className="messages-integration-close" aria-label={t('Close')} title={t('Close')} onClick={() => setIntegrationBanner(null)}><X size={15} aria-hidden="true" /></button>
                </div>}
                {inChatSearchOpen && <div className="chat-inline-search">
                  <Search size={16} aria-hidden="true" />
                  <input ref={inlineSearchRef} type="search" value={inChatQuery} onChange={event => setInChatQuery(event.target.value)} placeholder={t('Search in this chat')} aria-label={t('Search in this chat')}
                    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setInChatQuery(''); setInChatSearchOpen(false); } }} />
                  <button type="button" className="apps-icon-btn" aria-label={t('Clear search')} title={t('Clear search')} onClick={() => { setInChatQuery(''); setInChatSearchOpen(false); }}><X size={16} aria-hidden="true" /></button>
                </div>}
                {headerPanel && <section className="chat-header-panel" aria-label={headerPanel === 'threads' ? t('Threads') : headerPanel === 'shared' ? t('Shared') : t('Pinned messages')}>
                  <header><h3>{headerPanel === 'threads' ? t('Threads') : headerPanel === 'shared' ? t('Shared') : t('Pinned messages')}</h3><button type="button" className="apps-icon-btn" aria-label={t('Close')} title={t('Close')} onClick={() => setHeaderPanel(null)}><X size={16} aria-hidden="true" /></button></header>
                  {headerPanel === 'threads' && (threadRoots.length ? <ul className="chat-panel-list">{threadRoots.map(root => {
                    const rootAuthor = root.authorUid === account?.id ? t('You') : personDisplayName({ displayName: root.authorName, email: root.authorEmail }, t('Member'));
                    const count = Number(root.replyCount) || replyCounts.get(root.id) || 0;
                    return <li key={root.id}><button type="button" onClick={() => { setThreadRootId(root.id); setHeaderPanel(null); }}><strong>{rootAuthor}</strong><span>{messagePreview(root.body, 120) || t('Message deleted')}</span><em>{count === 1 ? t('1 reply') : t('{count} replies', { count: count.toLocaleString(locale) })}</em></button></li>;
                  })}</ul> : <p className="apps-muted">{t('No threads yet.')}</p>)}
                  {headerPanel === 'shared' && (sharedMessages.length ? <ul className="chat-panel-list">{sharedMessages.flatMap(message => messageAttachmentList(message).map(attachment => <li key={message.id + ':' + attachment.id}><button type="button" onClick={() => void openAttachment(message, attachment)}><strong>{attachment.name}</strong><span>{message.authorUid === account?.id ? t('You') : personDisplayName({ displayName: message.authorName, email: message.authorEmail }, t('Member'))}</span><em>{messageTime(message.createdAt, locale)}</em></button></li>))}</ul> : <p className="apps-muted">{t('No shared files.')}</p>)}
                  {headerPanel === 'pinned' && (pinnedQuery.isPending && clientFeatures.pinnedMessages ? <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={2} /> : pinnedList.length ? <ul className="chat-panel-list">{pinnedList.map(message => {
                    const author = message.authorUid === account?.id ? t('You') : personDisplayName({ displayName: message.authorName, email: message.authorEmail }, t('Member'));
                    return <li key={message.id}><button type="button" onClick={() => {
                      const root = message.replyToId ? (threadRootIdOf(messages, message.id) || message.replyToId) : null;
                      pendingThreadRef.current = root;
                      if (root) setThreadRootId(root);
                      setParams(current => { const next = new URLSearchParams(current); next.set('m', message.id); if (root) next.set('t', root); else next.delete('t'); return next; });
                      setHeaderPanel(null);
                    }}><strong>{author}</strong><span>{messagePreview(message.body, 120) || t('Message deleted')}</span><em>{messageTime(message.createdAt, locale)}</em></button></li>;
                  })}</ul> : <p className="apps-muted">{t('No pinned messages yet.')}</p>)}
                </section>}
                <div className="messages-thread" ref={threadRef} aria-live="polite" onScroll={onThreadScroll}>
                  {threadQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} rows={4} />}
                  {threadQuery.isError && <StateMessage title={t('Messages could not be loaded.')} tone="error"><ProductAction onClick={() => threadQuery.refetch()}>{t('Try again')}</ProductAction></StateMessage>}
                  {threadQuery.isSuccess && !messages.length && <StateMessage title={t(personalSpace ? 'Only you are in this space.' : 'No messages yet')} detail={t(personalSpace ? 'Save a message, link or file here.' : 'Write the first message below.')} icon={MessageSquare} />}
                  {threadQuery.isSuccess && messages.length > 0 && inChatSearchOpen && inChatQuery.trim() && !displayedMessages.length && <StateMessage title={t('No matching messages.')} icon={MessageSquare} />}
                  {threadQuery.hasNextPage && lookupIssue?.action !== 'limit' && <div className="messages-history-more">
                    <ProductAction variant="quiet" busy={threadQuery.isFetchingNextPage} onClick={() => void loadOlderMessages()}>{t('Load earlier messages')}</ProductAction>
                    {threadQuery.isFetchNextPageError && <span className="files-dialog-error" role="alert">{t('Messages could not be loaded.')}</span>}
                  </div>}
                  {displayedMessages.map(message => {
                    const mine = message.authorUid === account?.id;
                    const authorName = mine ? t('You') : personDisplayName({ displayName: message.authorName, email: message.authorEmail }, t('Member'));
                    const authorPhoto = message.authorPhotoURL || '';
                    const replyCount = Number(message.replyCount) || replyCounts.get(message.id) || 0;
                    const unreadReplies = Number(message.unreadReplyCount) || 0;
                    const preview = linkPreviews && !message.deleted ? linkPreviewFromText(message.body, linkOrigin) : null;
                    return <article key={message.id} id={`messages-message-${message.id}`} data-message-row tabIndex={-1} className="messages-bubble-row" data-mine={mine || undefined} data-deleted={message.deleted || undefined} data-focused={focusMessageId === message.id || undefined}>
                      {!mine && <Avatar name={authorName} seed={message.authorEmail || authorName} photoURL={authorPhoto} className="messages-bubble-avatar" />}
                      <div className="messages-bubble-stack">
                        <header className="messages-bubble-meta"><strong>{authorName}</strong><MessageTime message={message} locale={locale} t={t} /></header>
                        <div className="messages-bubble">
                          {message.replyTo && <div className="messages-reply-preview"><Reply size={13} aria-hidden="true" /><span>{String(message.replyTo.authorEmail || '').toLowerCase() === String(account?.email || '').toLowerCase() ? t('You') : personDisplayName({ displayName: message.replyTo.authorName, email: message.replyTo.authorEmail }, t('Member'))}: {messagePreview(message.replyTo.body, 180) || t('Message deleted')}</span></div>}
                          {message.deleted ? <p className="messages-deleted">{t('Message deleted')}</p> : editingId === message.id
                            ? <div className="messages-edit"><textarea autoFocus maxLength={4000} className="v-field" rows={2} value={editBody} onChange={event => setEditBody(event.target.value)} aria-label={t('Edit message')}
                                onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setEditingId(null); } if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); void saveEdit(message); } }} /><div><ProductAction variant="quiet" onClick={() => setEditingId(null)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" disabled={!editBody.trim()} onClick={() => void saveEdit(message)}>{t('Update')}</ProductAction></div></div>
                            : message.body && <div className="messages-body"><MessageBody text={message.body} members={displayMembers} /></div>}
                          <MessageBadges message={message} t={t} />
                          {messageAttachmentList(message).map(attachment => <button key={attachment.id} type="button" className="messages-attachment" onClick={() => void openAttachment(message, attachment)} aria-label={attachmentLabel(attachment, t)}><Paperclip size={15} aria-hidden="true" /><span>{attachment.name}</span>{nativeRoutes[attachment.kind] ? <ExternalLink size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}</button>)}
                          {preview && <LinkPreviewCard preview={preview} t={t} />}
                        </div>
                        {capabilities.reactions && message.reactions?.length > 0 && <div className="messages-reactions">{message.reactions.map(reaction => <button key={reaction.emoji} type="button" aria-pressed={reaction.mine} disabled={!online} onClick={() => void react(message, reaction.emoji)}>{reaction.emoji} {reaction.count}</button>)}</div>}
                        {capabilities.threads && !message.deleted && (replyCount > 0 || unreadReplies > 0) && <button type="button" className="messages-thread-link" onClick={() => { setThreadRootId(message.id); setHeaderPanel(null); }}>
                          <MessageSquare size={14} aria-hidden="true" />{replyCount === 1 ? t('1 reply') : t('{count} replies', { count: replyCount.toLocaleString(locale) })}
                          {unreadReplies > 0 && <span className="messages-thread-unread" aria-label={t('{count} unread', { count: unreadReplies })}>{t('{count} new', { count: unreadReplies })}</span>}
                        </button>}
                      </div>
                      {!message.deleted && <div className="messages-bubble-actions">
                        <MessageMenu label={t('Message actions')} locale={locale} returnFocus={returnFocus}>
                          <DropdownMenuItem onSelect={() => beginQuote(message)}><Quote aria-hidden="true" />{t('Quote in reply')}</DropdownMenuItem>
                          {capabilities.threads && <DropdownMenuItem onSelect={() => { setThreadRootId(message.id); setHeaderPanel(null); }}><MessageSquare aria-hidden="true" />{t('Reply in thread')}</DropdownMenuItem>}
                          {clientFeatures.forward && <DropdownMenuItem onSelect={() => { setForwarding(message); setForwardSearch(''); setForwardError(''); setReactingId(null); setReportingId(null); }}><Forward aria-hidden="true" />{t('Forward')}</DropdownMenuItem>}
                          <DropdownMenuItem onSelect={() => setTaskSource({ id: message.id, conversationId: activeConversation.id, accountId: account.id, workspaceId: ctx.workspaceId })}><CheckCircle2 aria-hidden="true" />{t('Create task')}</DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => void copyLink(activeConversation.id, message.id)}><Copy aria-hidden="true" />{t('Copy link to message')}</DropdownMenuItem>
                          {capabilities.reactions && <DropdownMenuItem disabled={!online} onSelect={() => { setReportingId(null); setReactingId(reactingId === message.id ? null : message.id); }}><Smile aria-hidden="true" />{t('React')}</DropdownMenuItem>}
                          {clientFeatures.messageStars && <DropdownMenuItem onSelect={() => void toggleMessageStar(message)}>{message.starred ? <Star aria-hidden="true" /> : <Star aria-hidden="true" />}{t(message.starred ? 'Unstar' : 'Star')}</DropdownMenuItem>}
                          {clientFeatures.messagePins && <DropdownMenuItem onSelect={() => void toggleMessagePin(message)}>{message.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}{t(message.pinned ? 'Unpin' : 'Pin')}</DropdownMenuItem>}
                          {clientFeatures.markUnread && <DropdownMenuItem onSelect={() => void markUnreadConversation(activeConversation, message.id)}><MailOpen aria-hidden="true" />{t('Mark as unread')}</DropdownMenuItem>}
                          {mine && capabilities.edits && message.body && <DropdownMenuItem onSelect={() => { setEditingId(message.id); setEditBody(message.body); }}><Pencil aria-hidden="true" />{t('Edit message')}</DropdownMenuItem>}
                          <DropdownMenuSeparator />
                          {mine
                            ? <DropdownMenuItem className="messages-danger" onSelect={() => setConfirm({ kind: 'delete-message', message })}><Trash2 aria-hidden="true" />{t('Delete message')}</DropdownMenuItem>
                            : <DropdownMenuItem onSelect={() => { setReactingId(null); setReportNote(''); setReportingId(reportingId === message.id ? null : message.id); }}><Flag aria-hidden="true" />{t('Report message')}</DropdownMenuItem>}
                        </MessageMenu>
                      </div>}
                      {reactingId === message.id && <div className="messages-emoji-picker" role="group" aria-label={t('Choose a reaction')}>{EMOJIS.map((emoji, index) => <button key={emoji} autoFocus={index === 0} type="button" onClick={() => void react(message, emoji)} aria-label={emoji}>{emoji}</button>)}</div>}
                      {reportingId === message.id && <div className="messages-report-form">
                        <label>{t('Report reason')}<select autoFocus className="v-field" value={reportReason} onChange={event => setReportReason(event.target.value)}>{REASONS.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
                        <label>{t('Additional details')}<textarea className="v-field" rows={2} maxLength={1000} value={reportNote} onChange={event => setReportNote(event.target.value)} placeholder={t('Add details (optional)')} /></label>
                        <div><ProductAction variant="quiet" onClick={() => { setReportingId(null); setReportNote(''); }}>{t('Cancel')}</ProductAction><ProductAction variant="secondary" onClick={() => void report(message)}>{t('Submit report')}</ProductAction></div>
                      </div>}
                    </article>;
                  })}
                </div>
                <form className="messages-composer" onSubmit={send}>
                  {quote && <div className="messages-composer-reply"><Quote size={14} aria-hidden="true" /><span>{t('Quoting {name}', { name: quote.authorName })}: {messagePreview(quote.body, 90)}</span><button type="button" onClick={() => setQuote(null)} aria-label={t('Cancel quote')}><X size={14} aria-hidden="true" /></button></div>}
                  {attachments.length > 0 && <div className="messages-composer-attachments">
                    {attachments.map(item => <div key={item.id} className="messages-composer-reply"><Paperclip size={14} aria-hidden="true" /><span>{item.name}</span><button type="button" onClick={() => setAttachments(previous => previous.filter(row => row.id !== item.id))} aria-label={t('Remove attachment')}><X size={14} aria-hidden="true" /></button></div>)}
                  </div>}
                  {uploading && <div className="messages-composer-reply" role="status"><span>{t('Uploading…')}</span></div>}
                  {uploadError && <p className="files-dialog-error" role="alert">{uploadError}</p>}
                  {linkOpen && <div className="messages-link-form" role="group" aria-label={t('Insert link')}>
                    <label>{t('Link URL')}<input ref={linkUrlRef} className="v-field" value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder={t('Link URL (https:// or mailto:)')}
                      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submitLink(event); } if (event.key === 'Escape') { event.preventDefault(); closeLinkForm(); } }} /></label>
                    <label>{t('Link label')}<input className="v-field" value={linkLabel} maxLength={120} onChange={event => setLinkLabel(event.target.value)}
                      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submitLink(event); } if (event.key === 'Escape') { event.preventDefault(); closeLinkForm(); } }} /></label>
                    <div className="messages-link-actions"><ProductAction variant="quiet" type="button" onClick={closeLinkForm}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="button" onClick={submitLink}>{t('Insert link')}</ProductAction></div>
                    {linkError && <p className="files-dialog-error" role="alert">{linkError}</p>}
                  </div>}
                  {formatOpen && <div className="messages-format-bar chat-format-popover" role="group" aria-label={t('Message formatting')}>
                    {FORMAT_ACTIONS.map(action => {
                      const Icon = action.icon;
                      return <button key={action.id} type="button" onClick={() => applyFormat(action.id)} disabled={sending} aria-label={t(action.label)}
                        title={action.keys ? `${t(action.label)} (${action.keys})` : t(action.label)} aria-expanded={action.id === 'link' ? Boolean(linkOpen) : undefined} data-active={(action.id === 'link' && linkOpen) || undefined}>
                        <Icon size={17} aria-hidden="true" /><span>{t(action.label)}</span>
                      </button>;
                    })}
                  </div>}
                  <div className={`chat-composer-row ${capabilities.attachments ? 'has-attach' : ''}`} data-attach={capabilities.attachments ? 'true' : 'false'}>
                    {capabilities.attachments && <div className="messages-attach-wrap">
                      <button type="button" className="apps-icon-btn" disabled={!online || sending || uploading} onClick={() => setAttachMenuOpen(open => !open)} aria-label={t('Attach a file')} title={t('Attach a file')} aria-expanded={attachMenuOpen}><Paperclip size={18} aria-hidden="true" /></button>
                      {attachMenuOpen && <div className="messages-attach-menu" role="menu" aria-label={t('Attach a file')}>
                        <button type="button" role="menuitem" onClick={() => { setAttachMenuOpen(false); fileInputRef.current?.click(); }}><FileUp size={16} aria-hidden="true" /><span>{t('Upload from computer')}</span></button>
                        <button type="button" role="menuitem" onClick={() => { setAttachMenuOpen(false); setPickerOpen(true); }}><Paperclip size={16} aria-hidden="true" /><span>{t('Choose from Files')}</span></button>
                      </div>}
                      <input ref={fileInputRef} type="file" multiple={clientFeatures.multiAttachments} hidden onChange={handleFilePick} aria-hidden="true" tabIndex={-1} />
                    </div>}
                    <button type="button" className="chat-format-trigger" aria-label={t('Format')} title={t('Format')} aria-expanded={formatOpen} onClick={() => setFormatOpen(open => !open)}><Bold size={17} aria-hidden="true" /><span>{t('Format')}</span></button>
                    <textarea ref={composerRef} className="v-field" rows={2} maxLength={4000} value={draft} disabled={!online} readOnly={sending}
                      onChange={event => { const next = event.target.value; updateDraft(next); updateMention(next, event.target.selectionStart ?? next.length); }}
                      onClick={event => updateMention(draft, event.currentTarget.selectionStart ?? draft.length)}
                      placeholder={online ? t('Write a message…') : t('Reconnect to send messages.')} aria-label={t('Message')} onKeyDown={onComposerKeyDown} />
                    <ProductAction variant="primary" type="submit" aria-label={t('Send')} title={t('Send')} busy={sending} disabled={!online || sending || uploading || (!draft.trim() && !attachments.length)}><Send size={18} aria-hidden="true" /><span>{t('Send')}</span></ProductAction>
                  </div>
                  {liveMarkdown && draft.trim() && <div className="messages-composer-preview" aria-label={t('Formatting preview')}>
                    <span className="messages-preview-label">{t('Preview')}</span>
                    <div className="messages-body"><MessageBody text={draft} members={displayMembers} /></div>
                    {activePreviewLink && <LinkPreviewCard preview={activePreviewLink} t={t} />}
                  </div>}
                  {mentionOptions.length > 0 && <div className="messages-mentions" role="listbox" aria-label={t('Mention a member')}>
                    {mentionOptions.map((member, index) => <button key={member.uid || member.email} type="button" role="option" aria-selected={index === mentionIndex} className="messages-mention-option" onMouseDown={event => event.preventDefault()} onClick={() => chooseMention(member)}>
                      <Avatar name={member.displayName} seed={member.email} photoURL={member.photoURL} className="messages-mention-avatar" />
                      <span><strong>{member.displayName}</strong><em>{member.email}</em></span>
                    </button>)}
                  </div>}
                  {sendError && <p className="files-dialog-error" role="alert">{sendError}</p>}
                </form>
              </section>
              {hasThread && <ThreadPanel thread={thread} accountId={account?.id} locale={locale} t={t} threadDraft={threadDraft} setThreadDraft={setThreadDraft} threadSending={threadSending} threadError={threadError} online={online} sendThreadReply={sendThreadReply} openAttachment={openAttachment} onClose={closeThread} members={displayMembers}
                followAvailable={clientFeatures.threadFollow} onToggleFollow={() => void toggleThreadFollow()} focusMessageId={focusMessageId} />}
            </div> : <div className="chat-empty-pane">
              <button type="button" className="chat-icon-btn chat-empty-close" aria-label={t('Close split pane')} title={t('Close split pane')} onClick={() => setSplitPaneOpen(false)}><X size={20} aria-hidden="true" /></button>
              <EmptyChatIllustration label={t('Select a conversation to view')} />
              <h2>{t('Select a conversation to view')}</h2>
              <p>{t('Go to settings to change split pane mode')}</p>
            </div>}
          </section>}
        </div>}
      </div>
    </div>
    <ChatSettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} locale={locale} t={t} chatMode={chatMode} setChatMode={setChatMode} density={density} setDensity={setDensity} liveMarkdown={liveMarkdown} setLiveMarkdown={setLiveMarkdown}
      linkPreviews={linkPreviews} setLinkPreviews={setLinkPreviews} desktopNotifications={desktopNotifications} setDesktopNotifications={setDesktopNotifications} permission={notificationPermission} onEnableNotifications={enableNotifications}
      doNotDisturb={doNotDisturb} setDoNotDisturb={setDoNotDisturb} restoreFocus={restoreMenuFocus} />
    <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} locale={locale} t={t} restoreFocus={restoreMenuFocus} shortcutsEnabled={shortcutsEnabled} setShortcutsEnabled={setShortcutsEnabled} />
    <Dialog open={Boolean(confirm)} onOpenChange={open => { if (!open && !confirmBusy) setConfirm(null); }}>
      <DialogContent className="files-dialog messages-confirm-dialog" lang={locale} onCloseAutoFocus={restoreMenuFocus}>
        <DialogHeader>
          <DialogTitle>{t(confirm?.kind === 'delete-message' ? 'Delete this message?' : confirm?.kind === 'delete-conversation' ? 'Delete this conversation?' : 'Leave this space?')}</DialogTitle>
        </DialogHeader>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" disabled={confirmBusy} onClick={() => setConfirm(null)}>{t('Cancel')}</ProductAction>
          <ProductAction className="files-danger" busy={confirmBusy} onClick={() => void confirmRemoval()}>{t(confirm?.kind === 'delete-message' ? 'Delete' : confirm?.kind === 'delete-conversation' ? 'Delete' : 'Leave')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={dialogOpen} onOpenChange={open => { if (!open && !createBusy) setDialogOpen(false); }}>
      <DialogContent lang={locale} className="files-dialog chat-new-chat-dialog">
        <DialogHeader>
          <DialogTitle>{t(personalChat ? 'Notes to self' : newMode === 'space' ? 'Create a space' : 'New chat')}</DialogTitle>
          <DialogDescription>{personalChat
            ? [t('No other workspace members are available yet.'), t('Save links, files and ideas in a space just for you.')].join(' ')
            : t(privateOnly ? 'Only you will be in this space.' : 'You can only message members of this workspace.')}</DialogDescription>
        </DialogHeader>
        <form className="files-dialog-form chat-new-chat-form" onSubmit={createConversation}>
          {newMode === 'space' && <label htmlFor="chat-space-name">{t('Name')}<input id="chat-space-name" className="v-field" maxLength={120} value={newTitle} onChange={event => setNewTitle(event.target.value)} placeholder={t('Enter a space name')} autoFocus /></label>}
          {!privateOnly && <div className="chat-people-picker">
            <div className="chat-people-search"><Search size={17} aria-hidden="true" /><input type="search" value={contactSearch} onChange={event => setContactSearch(event.target.value)} placeholder={t('Search for people')} aria-label={t('Search for people')} autoComplete="off" autoFocus={newMode === 'chat'} /></div>
            {selectedContacts.length > 0 && <div className="chat-chip-row">{selectedContacts.map(contact => {
              const contactName = personDisplayName(contact, contact.email);
              return <span key={contact.uid} className="chat-member-chip"><Avatar name={contactName} seed={contact.email} photoURL={contact.photoURL} className="chat-chip-avatar" /><span>{contactName}</span><button type="button" aria-label={t('Remove {name}', { name: contactName })} title={t('Remove {name}', { name: contactName })} onClick={() => removeContact(contact.uid)}><X size={14} aria-hidden="true" /></button></span>;
            })}</div>}
            <div className="chat-contact-list" role="listbox" aria-label={t('Search for people')} aria-multiselectable="true">
              {peopleQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={3} />}
              {peopleQuery.isError && <StateMessage title={t('People could not be loaded.')} tone="error"><ProductAction onClick={() => peopleQuery.refetch()}>{t('Try again')}</ProductAction></StateMessage>}
              {peopleQuery.isSuccess && !peopleQuery.isFetching && !filteredContacts.length && <p className="apps-muted">{t('No people found.')}</p>}
              {filteredContacts.map(contact => {
                const contactName = personDisplayName(contact, contact.email);
                const selected = selectedContacts.some(row => row.uid === contact.uid);
                return <button key={contact.uid} type="button" role="option" aria-selected={selected} className="chat-contact-option" onClick={() => toggleContact(contact)}>
                  <Avatar name={contactName} seed={contact.email} photoURL={contact.photoURL} className="chat-contact-avatar" />
                  <span><strong>{contactName}</strong><em>{contact.email}</em></span>
                  {selected && <Check size={17} aria-hidden="true" />}
                </button>;
              })}
            </div>
          </div>}
          {createError && <p className="files-dialog-error" role="alert">{createError}</p>}
          <DialogFooter className="files-dialog-actions chat-new-chat-actions">
            {newMode === 'chat' ? <button type="button" className="chat-link-btn" onClick={() => { setNewMode('space'); setCreateError(''); }}>{t('Create a space')}</button>
              : <button type="button" className="chat-link-btn" onClick={() => { setNewMode('chat'); setCreateError(''); }}>{t('New chat')}</button>}
            <span className="chat-actions-spacer" />
            <ProductAction variant="quiet" type="button" disabled={createBusy} onClick={() => setDialogOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" busy={createBusy} disabled={newMode === 'space' ? !newTitle.trim() : !personalChat && selectedContacts.length === 0}>{t(personalChat ? 'Open notes to self' : newMode === 'space' ? 'Create' : 'Start chat')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={editOpen} onOpenChange={open => { if (!editBusy) setEditOpen(open); }}>
      <DialogContent lang={locale} className="files-dialog messages-edit-dialog" onCloseAutoFocus={restoreMenuFocus}>
        <DialogHeader><DialogTitle>{t('Edit conversation')}</DialogTitle></DialogHeader>
        <form className="files-dialog-form" onSubmit={saveConversation}>
          <label htmlFor="messages-edit-title">{t('Name')}</label>
          <input id="messages-edit-title" className="v-field" maxLength={120} value={editTitle} onChange={event => setEditTitle(event.target.value)} />
          <label htmlFor="messages-edit-description">{t('Description')}</label>
          <textarea id="messages-edit-description" className="v-field" rows={3} maxLength={500} value={editDescription} placeholder={t('What is this conversation about?')} onChange={event => setEditDescription(event.target.value)} />
          {editError && <p className="files-dialog-error" role="alert">{editError}</p>}
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" disabled={editBusy} onClick={() => setEditOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" busy={editBusy}>{t('Save')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    {taskSource && taskSource.conversationId === activeConversation?.id && taskSource.accountId === account?.id &&
      taskSource.workspaceId === ctx?.workspaceId && messages.some(row => row.id === taskSource.id && !row.deleted) &&
      <MessageTaskDialog client={client} t={t} accountId={account.id} workspaceId={ctx.workspaceId}
        conversationId={activeConversation.id} messageId={taskSource.id} onDismiss={() => setTaskSource(null)}
        onCreated={to => {
          setTaskSource(null);
          setIntegrationBanner({ tone: 'success', message: t('Task created'), to, linkLabel: t('Open in Tasks') });
        }} />}
    <Dialog open={Boolean(forwarding)} onOpenChange={open => { if (!open && !forwardBusy) { setForwarding(null); setForwardSearch(''); setForwardError(''); } }}>
      <DialogContent lang={locale} className="files-dialog messages-forward-dialog" onCloseAutoFocus={restoreMenuFocus}>
        <DialogHeader><DialogTitle>{t('Forward message')}</DialogTitle></DialogHeader>
        <div className="chat-forward-body">
          {forwarding && <p className="chat-forward-preview">{messagePreview(forwarding.body, 160) || t('Attachment')}</p>}
          <div className="chat-people-search"><Search size={17} aria-hidden="true" /><input type="search" value={forwardSearch} onChange={event => setForwardSearch(event.target.value)} placeholder={t('Search conversations')} aria-label={t('Search conversations')} autoComplete="off" autoFocus /></div>
          <div className="chat-contact-list" role="listbox" aria-label={t('Search conversations')}>
            {forwardTargets.length ? forwardTargets.map(conversation => {
              const peer = displayPeer(conversation);
              const name = displayConversationName(conversation, peer);
              return <button key={conversation.id} type="button" role="option" aria-selected="false" className="chat-contact-option" disabled={forwardBusy} onClick={() => void forwardToConversation(conversation)}>
                <Avatar name={name} seed={peer.email || conversation.title || name} photoURL={peer.photoURL} className="chat-contact-avatar" />
                <span><strong>{name}</strong><em>{t(conversation.kind === 'direct' ? 'Direct message' : 'Space')}</em></span>
              </button>;
            }) : <p className="apps-muted">{t('No conversations found.')}</p>}
          </div>
          {forwardError && <p className="files-dialog-error" role="alert">{forwardError}</p>}
        </div>
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="quiet" type="button" disabled={forwardBusy} onClick={() => { setForwarding(null); setForwardSearch(''); setForwardError(''); }}>{t('Cancel')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={Boolean(linkFallback)} onOpenChange={open => { if (!open) setLinkFallback(''); }}>
      <DialogContent lang={locale} className="files-dialog messages-link-dialog" onCloseAutoFocus={restoreMenuFocus}>
        <DialogHeader><DialogTitle>{t('Copy link')}</DialogTitle></DialogHeader>
        <p className="apps-muted">{t('Select and copy the link below.')}</p>
        <input className="v-field" readOnly value={linkFallback} autoFocus onFocus={event => event.target.select()} aria-label={t('Copy link')} />
        <DialogFooter className="files-dialog-actions">
          <ProductAction variant="primary" type="button" onClick={() => setLinkFallback('')}>{t('Close')}</ProductAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={eventOpen} onOpenChange={open => { if (!eventBusy) setEventOpen(open); }}>
      <DialogContent lang={locale} className="files-dialog messages-event-dialog" onCloseAutoFocus={restoreMenuFocus}>
        <DialogHeader><DialogTitle>{t('Create event')}</DialogTitle></DialogHeader>
        <form className="files-dialog-form messages-event-form" onSubmit={createCalendarEvent}>
          <label htmlFor="messages-event-title">{t('Title')}<input id="messages-event-title" className="v-field" maxLength={200} value={eventTitle} onChange={event => setEventTitle(event.target.value)} autoFocus /></label>
          <div className="messages-event-times">
            <label htmlFor="messages-event-start">{t('Start time')}<input id="messages-event-start" type="datetime-local" className="v-field" value={eventStart} onChange={event => setEventStart(event.target.value)} /></label>
            <label htmlFor="messages-event-end">{t('End time')}<input id="messages-event-end" type="datetime-local" className="v-field" value={eventEnd} onChange={event => setEventEnd(event.target.value)} /></label>
          </div>
          <label htmlFor="messages-event-guests">{t('Guests')}<input id="messages-event-guests" className="v-field" value={eventGuests} onChange={event => setEventGuests(event.target.value)} placeholder={t('Add guests')} /></label>
          <label htmlFor="messages-event-description">{t('Description')}<textarea id="messages-event-description" className="v-field" rows={2} maxLength={2000} value={eventDescription} placeholder={t('Add description')} onChange={event => setEventDescription(event.target.value)} /></label>
          <label className="chat-checkbox-row messages-event-meet">
            <input type="checkbox" checked={eventAddMeeting} disabled={typeof client.createMeeting !== 'function' || eventBusy} onChange={event => setEventAddMeeting(event.target.checked)} />
            <span>{t('Add video meeting')}</span>
          </label>
          {eventError && <p className="files-dialog-error" role="alert">{eventError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" disabled={eventBusy} onClick={() => setEventOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" busy={eventBusy} disabled={!eventTitle.trim() || !eventStart || !eventEnd}>{t('Create')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <FilesPickerDialog locale={locale} open={pickerOpen} onOpenChange={setPickerOpen} onPick={file => addAttachment({ id: file.id, name: file.name, kind: file.kind, mimeType: file.mimeType, sizeBytes: file.sizeBytes })} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Attach a file or Workspace item')}
      kinds={['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']} />
  </div>;
}

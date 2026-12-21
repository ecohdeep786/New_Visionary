import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bold, Code, Download, ExternalLink, Flag, Italic, LogOut, MessageSquare, Paperclip, Pencil, Plus, Reply, Search, Send, Star, Trash2, Users, Volume2, VolumeX, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { FilesPickerDialog, downloadBlob, formatWhen } from '@/components/dashboard/WorkspaceAppsShared';
import { collectThread, parseMessageMarkup, sortConversations, wrapMessageSelection } from '@/lib/messageFormat';
import '@/styles/workspace-apps.css';

const EMOJIS = ['👍', '❤️', '😂', '🎉', '👀', '✅'];
const REASONS = [['spam', 'Spam'], ['harassment', 'Harassment'], ['unsafe', 'Unsafe content'], ['other', 'Other']];
const nativeRoutes = { document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets', slide: '/dashboard/slides', form: '/dashboard/forms', canvas: '/dashboard/canvas', project: '/dashboard/projects' };

function MessageBody({ text }) {
  return parseMessageMarkup(text).map((token, index) => {
    if (token.type === 'bold') return <strong key={index}>{token.text}</strong>;
    if (token.type === 'italic') return <em key={index}>{token.text}</em>;
    if (token.type === 'strike') return <s key={index}>{token.text}</s>;
    if (token.type === 'code') return <code key={index}>{token.text}</code>;
    return token.text;
  });
}

export default function WorkspaceMessages() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams(); const queryClient = useQueryClient();
  const activeId = params.get('c');
  const [dialogOpen, setDialogOpen] = useState(false); const [newKind, setNewKind] = useState('direct'); const [newTitle, setNewTitle] = useState(''); const [selectedContacts, setSelectedContacts] = useState([]); const [createBusy, setCreateBusy] = useState(false); const [createError, setCreateError] = useState('');
  const [searchInput, setSearchInput] = useState(''); const [searchTerm, setSearchTerm] = useState('');
  const [draft, setDraft] = useState(''); const [replyTo, setReplyTo] = useState(null); const [attachment, setAttachment] = useState(null); const [pickerOpen, setPickerOpen] = useState(false);
  const [sending, setSending] = useState(false); const [sendError, setSendError] = useState(''); const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState(null); const [editBody, setEditBody] = useState(''); const [reactingId, setReactingId] = useState(null); const [reportingId, setReportingId] = useState(null); const [reportReason, setReportReason] = useState('spam');
  const [threadRootId, setThreadRootId] = useState(null); const [threadDraft, setThreadDraft] = useState(''); const [threadSending, setThreadSending] = useState(false);
  const [editOpen, setEditOpen] = useState(false); const [editTitle, setEditTitle] = useState(''); const [editDescription, setEditDescription] = useState(''); const [editBusy, setEditBusy] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const threadRef = useRef(null); const composerRef = useRef(null);
  const autoSelected = useRef(false);
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener('online', on); window.addEventListener('offline', off); return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); }; }, []);
  const conversationsQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'], enabled: Boolean(account?.id && ctx?.workspaceId), retry: false, refetchInterval: 6000,
    queryFn: ({ signal }) => client.conversations(signal),
  });
  const contactsQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'contacts'], enabled: Boolean(account?.id && ctx?.workspaceId && dialogOpen), retry: false,
    queryFn: ({ signal }) => client.messageContacts(signal),
  });
  const conversations = useMemo(() => sortConversations(conversationsQuery.data?.conversations || []), [conversationsQuery.data]);
  const activeConversation = conversations.find(row => row.id === activeId) || null;
  const canEditConversation = Boolean(activeConversation && activeConversation.kind !== 'direct' && (activeConversation.createdBy === account?.id || activeConversation.members?.some(member => member.uid === account?.id && member.role === 'owner')));
  useEffect(() => { if (!autoSelected.current && !activeId && conversations[0] && !dialogOpen) { autoSelected.current = true; setParams({ c: conversations[0].id }, { replace: true }); } }, [conversations, activeId, dialogOpen]);
  const threadQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId], enabled: Boolean(account?.id && ctx?.workspaceId && activeId), retry: false, refetchInterval: 3500,
    queryFn: ({ signal }) => client.messages(activeId, {}, signal),
  });
  const messages = threadQuery.data?.messages || [];
  const thread = useMemo(() => (threadRootId ? collectThread(messages, threadRootId) : { root: null, replies: [] }), [messages, threadRootId]);
  useEffect(() => {
    if (!activeId || !messages.length) return;
    const last = messages[messages.length - 1];
    if (last && last.authorUid !== account?.id) { client.markConversationRead(activeId).then(() => queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] })).catch(() => {}); }
  }, [activeId, messages.length]);
  useEffect(() => { if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight; }, [messages.length, activeId]);
  useEffect(() => { setReplyTo(null); setAttachment(null); setDraft(''); setSendError(''); setEditingId(null); setReactingId(null); setReportingId(null); setThreadRootId(null); setThreadDraft(''); setEditOpen(false); }, [activeId]);
  const searchQuery = useQuery({
    queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'search', searchTerm], enabled: Boolean(account?.id && ctx?.workspaceId && searchTerm), retry: false,
    queryFn: ({ signal }) => client.messageSearch(searchTerm, signal),
  });
  function openDialog() { setNewKind('direct'); setNewTitle(''); setSelectedContacts([]); setCreateError(''); setDialogOpen(true); }
  async function createConversation(event) {
    event.preventDefault(); if (createBusy) return;
    setCreateBusy(true); setCreateError('');
    try {
      const emails = selectedContacts.map(contact => contact.email).filter(Boolean);
      if (newKind === 'direct' && emails.length !== 1) throw Error(t('Choose one person for a direct message.'));
      const result = await client.createConversation({ kind: newKind, title: newKind === 'group' ? newTitle.trim() : '', memberEmails: emails });
      await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] });
      setDialogOpen(false); setParams({ c: result.conversation.id });
    } catch (cause) { setCreateError(cause?.message || t('Conversation could not be created.')); } finally { setCreateBusy(false); }
  }
  async function send(event) {
    event.preventDefault(); if (!activeId || sending || (!draft.trim() && !attachment)) return;
    if (!online) { setSendError(t('Reconnect to send messages.')); return; }
    setSending(true); setSendError('');
    try {
      await client.sendMessage(activeId, { body: draft.trim(), replyToId: replyTo?.id || null, attachmentItemId: attachment?.id || null });
      setDraft(''); setReplyTo(null); setAttachment(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }),
      ]);
    } catch (cause) { setSendError(cause?.message || t('Message could not be sent.')); } finally { setSending(false); }
  }
  async function saveEdit(message) {
    if (!editBody.trim()) return;
    try { await client.editMessage(message.id, editBody.trim()); setEditingId(null); await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }); }
    catch (cause) { setNotice(cause?.message || t('Message could not be updated.')); }
  }
  async function deleteMessage(message) {
    try { await client.deleteMessage(message.id); await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }); }
    catch (cause) { setNotice(cause?.message || t('Message could not be deleted.')); }
  }
  async function react(message, emoji) {
    try { await client.toggleReaction(message.id, emoji); setReactingId(null); await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }); }
    catch (cause) { setNotice(cause?.message || t('Reaction could not be saved.')); }
  }
  async function report(message) {
    try { await client.reportMessage(message.id, reportReason, ''); setReportingId(null); setNotice(t('Report submitted. A moderator can review it.')); }
    catch (cause) { setNotice(cause?.message || t('Report could not be submitted.')); }
  }
  async function toggleMute() {
    if (!activeConversation) return;
    try { await client.muteConversation(activeConversation.id, !activeConversation.muted); await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }); }
    catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  async function leaveConversation() {
    if (!activeConversation) return;
    try { await client.leaveConversation(activeConversation.id); setParams({}); await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId] }); setNotice(t('You left the conversation.')); }
    catch (cause) { setNotice(cause?.message || t('Conversation could not be left.')); }
  }
  async function toggleStar(conversation) {
    try { await client.updateConversation(conversation.id, { starred: !conversation.starred }); await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }); }
    catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); }
  }
  function openEditConversation() {
    if (!activeConversation) return;
    setEditTitle(activeConversation.title || ''); setEditDescription(activeConversation.description || ''); setEditOpen(true);
  }
  async function saveConversation(event) {
    event.preventDefault(); if (!activeConversation || editBusy) return;
    if (!editTitle.trim()) { setNotice(t('Enter a conversation name.')); return; }
    setEditBusy(true);
    try {
      await client.updateConversation(activeConversation.id, { title: editTitle.trim(), description: editDescription.trim() });
      await queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId] });
      setEditOpen(false); setNotice(t('Conversation updated'));
    } catch (cause) { setNotice(cause?.message || t('Conversation could not be updated.')); } finally { setEditBusy(false); }
  }
  function applyFormat(marker) {
    const field = composerRef.current; if (!field) return;
    const result = wrapMessageSelection(draft, field.selectionStart, field.selectionEnd, marker);
    setDraft(result.text);
    requestAnimationFrame(() => { const next = composerRef.current; if (next) { next.focus(); next.setSelectionRange(result.selectionStart, result.selectionEnd); } });
  }
  async function sendThreadReply(event) {
    event.preventDefault(); if (!activeId || !threadRootId || threadSending || !threadDraft.trim()) return;
    if (!online) { setNotice(t('Reconnect to send messages.')); return; }
    setThreadSending(true);
    try {
      await client.sendMessage(activeId, { body: threadDraft.trim(), replyToId: threadRootId, attachmentItemId: null });
      setThreadDraft('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'thread', activeId] }),
        queryClient.invalidateQueries({ queryKey: ['apps-messages', account?.id, ctx?.workspaceId, 'conversations'] }),
      ]);
    } catch (cause) { setNotice(cause?.message || t('Message could not be sent.')); } finally { setThreadSending(false); }
  }
  async function openAttachment(message) {
    const attachment = message.attachment;
    if (!attachment?.id) return;
    const route = nativeRoutes[attachment.kind];
    if (route) { navigate(route + '?item=' + encodeURIComponent(attachment.id)); return; }
    try { const { blob } = await filesClient.content(attachment.id, { download: true }); downloadBlob(blob, attachment.name || 'attachment'); }
    catch { setNotice(t('Attachment is unavailable.')); }
  }
  function selectContact(uid) {
    const contact = (contactsQuery.data?.contacts || []).find(row => row.uid === uid); if (!contact) return;
    if (newKind === 'direct') setSelectedContacts([contact]);
    else setSelectedContacts(prev => prev.some(row => row.uid === uid) ? prev.filter(row => row.uid !== uid) : [...prev, contact]);
  }
  function submitSearch(event) { event.preventDefault(); setSearchTerm(searchInput.trim()); }
  const contacts = (contactsQuery.data?.contacts || []).filter(contact => !contact.self);

  return <div className="v-page v-apps-page v-apps-editor-page v-messages-page" lang={locale}>
    <header className="apps-library-header">
      <div className="apps-library-title"><span className="apps-app-icon" aria-hidden="true"><MessageSquare size={23} strokeWidth={1.75} /></span><div><h1>{t('Messages')}</h1><p>{t('Safe conversations with people in your workspace.')}</p></div></div>
      <div className="apps-library-actions">
        <form className="apps-search compact" role="search" onSubmit={submitSearch}><Search size={16} aria-hidden="true" /><input type="search" value={searchInput} onChange={event => setSearchInput(event.target.value)} placeholder={t('Search messages')} aria-label={t('Search messages')} />{searchTerm && <button type="button" onClick={() => { setSearchTerm(''); setSearchInput(''); }} aria-label={t('Clear search')}><X size={14} aria-hidden="true" /></button>}</form>
        <ProductAction variant="primary" onClick={openDialog}><Plus size={16} aria-hidden="true" />{t('New conversation')}</ProductAction>
      </div>
    </header>
    {notice && <div className="apps-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    {searchTerm && <section className="messages-search-results" aria-label={t('Search results')}>
      <header><h2>{t('Search results for “{query}”', { query: searchTerm })}</h2><button type="button" className="apps-icon-btn" onClick={() => { setSearchTerm(''); setSearchInput(''); }} aria-label={t('Close')}><X size={17} aria-hidden="true" /></button></header>
      {searchQuery.isPending && <p className="apps-muted" role="status">{t('Searching…')}</p>}
      {searchQuery.isError && <p className="files-dialog-error" role="alert">{t('Search failed.')}</p>}
      {searchQuery.data?.results?.length ? <ul>{searchQuery.data.results.map(result => <li key={result.id}><button type="button" onClick={() => { setParams({ c: result.conversationId }); setSearchTerm(''); setSearchInput(''); }}><strong>{result.conversationTitle || t('Conversation')}</strong><span>{result.snippet}</span><time>{formatWhen(result.createdAt, locale)}</time></button></li>)}</ul> : !searchQuery.isPending && <p className="apps-muted">{t('No matching messages in your conversations.')}</p>}
    </section>}
    <div className={`messages-layout ${activeId ? 'has-active' : ''} ${threadRootId ? 'has-thread' : ''}`}>
      <aside className="messages-list-pane" aria-label={t('Conversations')}>
        {conversationsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {conversationsQuery.isError && <p className="files-dialog-error" role="alert">{t('Messages could not be loaded.')}</p>}
        {!conversationsQuery.isPending && !conversations.length && <div className="apps-library-empty compact"><h2>{t('No conversations yet')}</h2><p>{t('Start a conversation with a workspace member.')}</p><ProductAction variant="primary" onClick={openDialog}><Plus size={16} aria-hidden="true" />{t('New conversation')}</ProductAction></div>}
        <ul className="messages-conversations">
          {conversations.map(conversation => <li key={conversation.id} className="messages-conversation-row">
            <button type="button" className="messages-conversation-item" aria-current={activeId === conversation.id ? 'true' : undefined} onClick={() => setParams({ c: conversation.id })}>
              <span className="messages-avatar" aria-hidden="true">{(conversation.title || 'C').slice(0, 1).toUpperCase()}</span>
              <span className="messages-conversation-copy">
                <strong>{conversation.title || t('Conversation')}</strong>
                <em>{conversation.lastMessage ? (conversation.lastMessage.deleted ? t('Message deleted') : conversation.lastMessage.body || t('Attachment')) : t('No messages yet')}</em>
              </span>
              <span className="messages-conversation-meta">{conversation.unreadCount > 0 && <b aria-label={t('{count} unread', { count: conversation.unreadCount })}>{conversation.unreadCount}</b>}{conversation.muted && <VolumeX size={13} aria-label={t('Muted')} />}</span>
            </button>
            <button type="button" className="messages-conversation-star" aria-label={t(conversation.starred ? 'Unstar conversation' : 'Star conversation')} aria-pressed={Boolean(conversation.starred)} onClick={() => void toggleStar(conversation)}><Star size={16} fill={conversation.starred ? 'currentColor' : 'none'} aria-hidden="true" /></button>
          </li>)}
        </ul>
      </aside>
      <section className="messages-thread-pane" aria-label={t('Conversation')}>
        {!activeConversation ? <div className="apps-library-empty"><span className="apps-empty-icon"><MessageSquare size={30} aria-hidden="true" /></span><h2>{t('Select a conversation')}</h2><p>{t('Messages stay inside the workspace and respect membership changes.')}</p></div> : <>
          <header className="messages-thread-head">
            <button type="button" className="apps-back messages-back" onClick={() => setParams({})} aria-label={t('Back to conversations')}>←</button>
            <div><h2>{activeConversation.title || t('Conversation')}</h2><span><Users size={14} aria-hidden="true" />{t('{count} members', { count: activeConversation.members?.length || 0 })}</span>{activeConversation.description && <p className="messages-thread-description">{activeConversation.description}</p>}</div>
            <div className="messages-thread-actions">
              {canEditConversation && <button type="button" className="apps-icon-btn" onClick={openEditConversation} aria-label={t('Edit conversation')}><Pencil size={16} aria-hidden="true" /></button>}
              <button type="button" className="apps-icon-btn" onClick={() => void toggleStar(activeConversation)} aria-label={t(activeConversation.starred ? 'Unstar conversation' : 'Star conversation')} aria-pressed={Boolean(activeConversation.starred)}><Star size={17} fill={activeConversation.starred ? 'currentColor' : 'none'} aria-hidden="true" /></button>
              <button type="button" className="apps-icon-btn" onClick={toggleMute} aria-label={t(activeConversation.muted ? 'Unmute conversation' : 'Mute conversation')} aria-pressed={activeConversation.muted}>{activeConversation.muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}</button>
              <button type="button" className="apps-icon-btn" onClick={leaveConversation} aria-label={t('Leave conversation')}><LogOut size={17} aria-hidden="true" /></button>
            </div>
          </header>
          <div className="messages-thread" ref={threadRef} aria-live="polite">
            {threadQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
            {threadQuery.isError && <p className="files-dialog-error" role="alert">{threadQuery.error?.message || t('Messages could not be loaded.')}</p>}
            {!threadQuery.isPending && !messages.length && <div className="messages-empty-thread"><h3>{t('No messages yet')}</h3><p>{t('Write the first message below.')}</p></div>}
            {messages.map(message => {
              const mine = message.authorUid === account?.id;
              return <article key={message.id} className="messages-bubble-row" data-mine={mine || undefined} data-deleted={message.deleted || undefined}>
                <div className="messages-bubble">
                  <header><strong>{mine ? t('You') : message.authorEmail || t('Member')}</strong><time dateTime={message.createdAt}>{formatWhen(message.createdAt, locale)}{message.editedAt ? ` · ${t('Edited')}` : ''}</time></header>
                  {message.replyTo && <div className="messages-reply-preview"><Reply size={13} aria-hidden="true" /><span>{message.replyTo.authorEmail}: {message.replyTo.body || t('Message deleted')}</span></div>}
                  {message.deleted ? <p className="messages-deleted">{t('Message deleted')}</p> : editingId === message.id
                    ? <div className="messages-edit"><textarea className="v-field" rows={2} value={editBody} onChange={event => setEditBody(event.target.value)} aria-label={t('Edit message')} /><div><ProductAction variant="quiet" onClick={() => setEditingId(null)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" onClick={() => saveEdit(message)}>{t('Save')}</ProductAction></div></div>
                    : message.body && <p className="messages-body"><MessageBody text={message.body} /></p>}
                  {message.attachment && <button type="button" className="messages-attachment" onClick={() => void openAttachment(message)} aria-label={`${t(nativeRoutes[message.attachment.kind] ? 'Open attachment' : 'Download attachment')}: ${message.attachment.name}`}><Paperclip size={15} aria-hidden="true" /><span>{message.attachment.name}</span>{nativeRoutes[message.attachment.kind] ? <ExternalLink size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}</button>}
                  {message.reactions?.length > 0 && <div className="messages-reactions">{message.reactions.map(reaction => <button key={reaction.emoji} type="button" aria-pressed={reaction.mine} disabled={!online} onClick={() => react(message, reaction.emoji)}>{reaction.emoji} {reaction.count}</button>)}</div>}
                </div>
                {!message.deleted && <div className="messages-bubble-actions">
                  <button type="button" onClick={() => setThreadRootId(message.id)} aria-label={t('Reply in thread')} aria-pressed={threadRootId === message.id}><MessageSquare size={14} aria-hidden="true" /></button>
                  <button type="button" onClick={() => { setReplyTo(message); setReactingId(null); }} aria-label={t('Reply')}><Reply size={14} aria-hidden="true" /></button>
                  <button type="button" onClick={() => setReactingId(reactingId === message.id ? null : message.id)} aria-label={t('React')}>☺</button>
                  {mine && message.body && <button type="button" onClick={() => { setEditingId(message.id); setEditBody(message.body); }} aria-label={t('Edit message')}><Pencil size={14} aria-hidden="true" /></button>}
                  {mine && <button type="button" onClick={() => deleteMessage(message)} aria-label={t('Delete message')}><Trash2 size={14} aria-hidden="true" /></button>}
                  {!mine && <button type="button" onClick={() => setReportingId(reportingId === message.id ? null : message.id)} aria-label={t('Report message')}><Flag size={14} aria-hidden="true" /></button>}
                </div>}
                {reactingId === message.id && <div className="messages-emoji-picker" role="group" aria-label={t('Choose a reaction')}>{EMOJIS.map(emoji => <button key={emoji} type="button" onClick={() => react(message, emoji)} aria-label={emoji}>{emoji}</button>)}</div>}
                {reportingId === message.id && <div className="messages-report-form"><label>{t('Report reason')}<select className="v-field" value={reportReason} onChange={event => setReportReason(event.target.value)}>{REASONS.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label><div><ProductAction variant="quiet" onClick={() => setReportingId(null)}>{t('Cancel')}</ProductAction><ProductAction variant="secondary" onClick={() => report(message)}>{t('Submit report')}</ProductAction></div></div>}
              </article>;
            })}
          </div>
          <form className="messages-composer" onSubmit={send}>
            {replyTo && <div className="messages-composer-reply"><Reply size={14} aria-hidden="true" /><span>{t('Replying to {name}', { name: replyTo.authorUid === account?.id ? t('yourself') : replyTo.authorEmail || t('Member') })}: {replyTo.body?.slice(0, 90)}</span><button type="button" onClick={() => setReplyTo(null)} aria-label={t('Cancel reply')}><X size={14} aria-hidden="true" /></button></div>}
            {attachment && <div className="messages-composer-reply"><Paperclip size={14} aria-hidden="true" /><span>{attachment.name}</span><button type="button" onClick={() => setAttachment(null)} aria-label={t('Remove attachment')}><X size={14} aria-hidden="true" /></button></div>}
            <div className="messages-format-bar" role="toolbar" aria-label={t('Message formatting')}>
              <button type="button" onClick={() => applyFormat('**')} aria-label={t('Bold')}><Bold size={15} aria-hidden="true" /></button>
              <button type="button" onClick={() => applyFormat('_')} aria-label={t('Italic')}><Italic size={15} aria-hidden="true" /></button>
              <button type="button" onClick={() => applyFormat('`')} aria-label={t('Code')}><Code size={15} aria-hidden="true" /></button>
              <span>{t('Shift+Enter for a new line')}</span>
            </div>
            <div className="messages-composer-row">
              <button type="button" className="apps-icon-btn" disabled={!online} onClick={() => setPickerOpen(true)} aria-label={t('Attach a file')}><Paperclip size={18} aria-hidden="true" /></button>
              <textarea ref={composerRef} className="v-field" rows={2} maxLength={4000} value={draft} disabled={!online} onChange={event => setDraft(event.target.value)} placeholder={online ? t('Write a message…') : t('Reconnect to send messages.')} aria-label={t('Message')}
                onKeyDown={event => {
                  if (event.ctrlKey || event.metaKey) {
                    const key = event.key.toLowerCase();
                    if (key === 'b') { event.preventDefault(); applyFormat('**'); return; }
                    if (key === 'i') { event.preventDefault(); applyFormat('_'); return; }
                    if (key === 'e') { event.preventDefault(); applyFormat('`'); return; }
                  }
                  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(event); }
                }} />
              <ProductAction variant="primary" type="submit" busy={sending} disabled={!online || (!draft.trim() && !attachment)}><Send size={16} aria-hidden="true" />{t('Send')}</ProductAction>
            </div>
            {sendError && <p className="files-dialog-error" role="alert">{sendError}</p>}
          </form>
        </>}
      </section>
      {activeId && threadRootId && thread.root && <aside className="messages-thread-panel" aria-label={t('Thread')}>
        <header className="messages-thread-panel-head"><div><h3>{t('Thread')}</h3><span>{thread.replies.length === 1 ? t('1 reply') : t('{count} replies', { count: thread.replies.length })}</span></div><button type="button" className="apps-icon-btn" onClick={() => { setThreadRootId(null); setThreadDraft(''); }} aria-label={t('Close thread')}><X size={17} aria-hidden="true" /></button></header>
        <div className="messages-thread-panel-body">
          <article className="messages-thread-card messages-thread-root">
            <header><strong>{thread.root.authorUid === account?.id ? t('You') : thread.root.authorEmail || t('Member')}</strong><time dateTime={thread.root.createdAt}>{formatWhen(thread.root.createdAt, locale)}</time></header>
            {thread.root.deleted ? <p className="messages-deleted">{t('Message deleted')}</p> : thread.root.body && <p className="messages-body"><MessageBody text={thread.root.body} /></p>}
          </article>
          {!thread.replies.length && <p className="apps-muted messages-thread-empty">{t('No replies yet. Start the thread below.')}</p>}
          {thread.replies.map(reply => <article key={reply.id} className="messages-thread-card messages-thread-reply">
            <header><strong>{reply.authorUid === account?.id ? t('You') : reply.authorEmail || t('Member')}</strong><time dateTime={reply.createdAt}>{formatWhen(reply.createdAt, locale)}{reply.editedAt ? ` · ${t('Edited')}` : ''}</time></header>
            {reply.deleted ? <p className="messages-deleted">{t('Message deleted')}</p> : reply.body && <p className="messages-body"><MessageBody text={reply.body} /></p>}
            {reply.attachment && <button type="button" className="messages-attachment" onClick={() => void openAttachment(reply)} aria-label={`${t(nativeRoutes[reply.attachment.kind] ? 'Open attachment' : 'Download attachment')}: ${reply.attachment.name}`}><Paperclip size={15} aria-hidden="true" /><span>{reply.attachment.name}</span>{nativeRoutes[reply.attachment.kind] ? <ExternalLink size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}</button>}
          </article>)}
        </div>
        <form className="messages-thread-composer" onSubmit={sendThreadReply}>
          <textarea className="v-field" rows={2} maxLength={4000} value={threadDraft} disabled={!online} onChange={event => setThreadDraft(event.target.value)} placeholder={online ? t('Reply in thread…') : t('Reconnect to send messages.')} aria-label={t('Thread reply')}
            onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void sendThreadReply(event); } }} />
          <ProductAction variant="primary" type="submit" busy={threadSending} disabled={!online || !threadDraft.trim()}><Send size={15} aria-hidden="true" />{t('Reply')}</ProductAction>
        </form>
      </aside>}
    </div>
    <Dialog open={dialogOpen} onOpenChange={open => { if (!open && !createBusy) setDialogOpen(false); }}>
      <DialogContent className="files-dialog messages-new-dialog">
        <DialogHeader><DialogTitle>{t('New conversation')}</DialogTitle><DialogDescription>{t('Only current members of this workspace can be added.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={createConversation}>
          <label htmlFor="messages-kind">{t('Conversation type')}</label>
          <select id="messages-kind" className="v-field" value={newKind} onChange={event => { setNewKind(event.target.value); setSelectedContacts([]); }}>
            <option value="direct">{t('Direct message')}</option><option value="group">{t('Group conversation')}</option>
          </select>
          {newKind === 'group' && <><label htmlFor="messages-title">{t('Name')}</label><input id="messages-title" className="v-field" maxLength={120} value={newTitle} onChange={event => setNewTitle(event.target.value)} placeholder={t('Project team')} /></>}
          <fieldset className="messages-contact-list"><legend>{t('People in this workspace')}</legend>
            {contactsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
            {!contactsQuery.isPending && !contacts.length && <p className="apps-muted">{t('No other workspace members are available yet. Create a group space without people for private notes.')}</p>}
            {contacts.map(contact => <label key={contact.uid} className="messages-contact-option"><input type={newKind === 'direct' ? 'radio' : 'checkbox'} name="messages-contact" checked={selectedContacts.some(row => row.uid === contact.uid)} onChange={() => selectContact(contact.uid)} /><span>{contact.email}</span></label>)}
          </fieldset>
          {newKind === 'group' && <p className="apps-muted">{t('Leave people unchecked to create a private space for your own notes and links.')}</p>}
          {createError && <p className="files-dialog-error" role="alert">{createError}</p>}
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" disabled={createBusy} onClick={() => setDialogOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" busy={createBusy} disabled={newKind === 'direct' ? selectedContacts.length !== 1 : !newTitle.trim() && selectedContacts.length === 0 && false}>{t('Create')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog open={editOpen} onOpenChange={open => { if (!editBusy) setEditOpen(open); }}>
      <DialogContent className="files-dialog messages-edit-dialog">
        <DialogHeader><DialogTitle>{t('Edit conversation')}</DialogTitle><DialogDescription>{t('Update the name and description for everyone in this conversation.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={saveConversation}>
          <label htmlFor="messages-edit-title">{t('Name')}</label>
          <input id="messages-edit-title" className="v-field" maxLength={120} value={editTitle} onChange={event => setEditTitle(event.target.value)} />
          <label htmlFor="messages-edit-description">{t('Description')}</label>
          <textarea id="messages-edit-description" className="v-field" rows={3} maxLength={500} value={editDescription} placeholder={t('What is this conversation about?')} onChange={event => setEditDescription(event.target.value)} />
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" disabled={editBusy} onClick={() => setEditOpen(false)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" busy={editBusy}>{t('Save')}</ProductAction></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <FilesPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={file => setAttachment({ id: file.id, name: file.name, kind: file.kind })} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Attach a file or Workspace item')}
      kinds={['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']} />
  </div>;
}

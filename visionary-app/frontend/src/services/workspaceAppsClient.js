import { createAuthTransport } from '../api/firebase/authTransport.js';
import { computerWorkspace } from '../lib/workspaceProvider.js';
import { nativeFileQuery } from '../lib/fileStorageScope.js';
import { versionRestorer } from '../lib/fileVersionHistory.js';

const transport = createAuthTransport({ basePath: '/api' });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[0-9a-f]{4}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const checkedId = value => { if (typeof value !== 'string' || !uuid.test(value)) throw Error('Invalid app response.'); return value; };
const command = fields => ({ version: 1, commandId: crypto.randomUUID(), ...fields });

const activityApps = {
  file: 'files', folder: 'files', shortcut: 'files', document: 'documents', sheet: 'sheets',
  slide: 'slides', note: 'notes', form: 'forms', canvas: 'canvas', project: 'projects',
  task: 'tasks', tasklist: 'tasks', event: 'calendar', meeting: 'meetings', conversation: 'messages',
};
const activityActions = new Set(['created', 'updated', 'opened', 'commented', 'submitted', 'starred',
  'completed', 'sent', 'joined', 'responded', 'available']);
const isTimestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;

// Home renders a title and builds a route from IDs. Don't propagate arbitrary
// links, content or account details from another service into the dashboard.
function readActivity(data) {
  if (!Array.isArray(data?.items) || data.items.length > 50 || typeof data.hasMore !== 'boolean') {
    throw Error('Invalid app response.');
  }
  const items = data.items.map(row => {
    const { id, app, kind, name, action, at, listId, startsAt } = row ?? {};
    if (typeof kind !== 'string' || !Object.hasOwn(activityApps, kind) || activityApps[kind] !== app
      || typeof name !== 'string' || !name.trim() || !activityActions.has(action) || !isTimestamp(at)
      || (kind === 'event' && !isTimestamp(startsAt))) throw Error('Invalid app response.');
    return {
      id: checkedId(id), app, kind, name, action, at,
      ...(kind === 'folder' && row.shared === true ? { shared: true } : {}),
      ...(kind === 'task' ? { listId: checkedId(listId) } : {}),
      ...(kind === 'event' ? { startsAt } : {}),
    };
  });
  return { items, hasMore: data.hasMore };
}

export function createWorkspaceAppsClient({ getAccountId, workspaceId, request = transport, getComputerMode = computerWorkspace }) {
  const computerMode = getComputerMode() === true;
  const guard = () => { if (!workspaceId || !getAccountId()) throw Object.assign(new Error('The workspace changed.'), { status: 409 }); };
  const call = async (path, options = {}) => {
    guard();
    const result = await request(path, { ...options, accountId: getAccountId(), beforeSend: guard });
    guard();
    return result;
  };
  const root = '/workspaces/' + encodeURIComponent(workspaceId) + '/apps';
  const itemPath = id => root + '/items/' + encodeURIComponent(checkedId(id));

  const activity = async (files, { q, app, limit, after } = {}, signal) => {
    const accountId = getAccountId();
    const beforeSend = () => {
      guard();
      if (getAccountId() !== accountId) throw Object.assign(new Error('The workspace changed.'), { status: 409 });
      signal?.throwIfAborted();
    };
    beforeSend();
    const query = new URLSearchParams();
    if (q) query.set('q', q);
    if (files || app) query.set('app', files ? 'files' : app);
    if (limit != null) query.set('limit', String(limit));
    if (after) query.set('after', after);
    const endpoint = files ? '/workspaces/' + encodeURIComponent(workspaceId) + '/files/activity' : root + '/activity';
    const path = endpoint + (query.size ? '?' + query : '');
    const result = await request(path, { accountId, beforeSend, signal });
    beforeSend();
    const page = readActivity(result);
    // Separate File history is only for the legacy split provider. Unified
    // history already includes File, and must carry the same server scope.
    if (files) {
      if (computerMode || result.workspaceApps === true || result.storageLocation !== 'computer'
        || page.items.some(row => row.app !== 'files')) throw Error('Invalid computer activity.');
    } else if (!nativeFileQuery({ isSuccess: true, data: result }, computerMode)) {
      throw Error('Invalid app response.');
    }
    return page;
  };
  const client = {
    activity: (params, signal) => activity(false, params, signal),
    computerActivity: (params, signal) => activity(true, params, signal),
    workspaceDirectory(q = '', signal) {
      const query = new URLSearchParams();
      if (q) query.set('q', q);
      return call(root + '/directory' + (query.size ? '?' + query : ''), { signal });
    },
    appList(app, params = {}, signal) {
      const query = new URLSearchParams();
      if (params.q) query.set('q', params.q);
      if (params.trash === 1 || params.trash === true || params.trash === '1' || params.trash === 'true') query.set('trash', '1');
      return call(root + '/' + encodeURIComponent(app) + '/items' + (query.size ? '?' + query : ''), { signal });
    },
    appCreate(app, name, content = null, signal, parentId = null) {
      return call(root + '/' + encodeURIComponent(app) + '/items', { method: 'POST', body: command({ name, content, ...(parentId ? { parentId } : {}) }), signal });
    },
    detail(id, signal) { return call(itemPath(id), { signal }); },
    embeddedMedia(parentItemId, fileId, signal) {
      return call(itemPath(parentItemId) + '/media/' + encodeURIComponent(checkedId(fileId)), {
        signal,
        readResponse: async response => ({
          blob: await response.blob(),
          mimeType: response.headers.get('content-type') || 'application/octet-stream',
          disposition: response.headers.get('content-disposition') || '',
        }),
      });
    },
    save(id, content, expectedRevision, signal, expectedName) {
      return call(itemPath(id), { method: 'PUT', body: command({ content, expectedRevision, ...(expectedName !== undefined ? { expectedName } : {}) }), signal });
    },
    renameItem(itemId, name, signal) {
      return call(itemPath(itemId) + '/rename', { method: 'POST', body: command({ name }), signal });
    },
    trashItem(itemId, signal) {
      return call(itemPath(itemId) + '/trash', { method: 'POST', body: command({}), signal });
    },
    restoreItem(itemId, signal) {
      return call(itemPath(itemId) + '/restore', { method: 'POST', body: command({}), signal });
    },
    deleteItemForever(itemId, signal) {
      return call(itemPath(itemId), { method: 'DELETE', body: command({}), signal });
    },
    emptyTrash(app, signal) {
      return call(root + '/trash?app=' + encodeURIComponent(app), { method: 'DELETE', body: command({}), signal });
    },
    revisions(id, signal) { return call(itemPath(id) + '/revisions', { signal }); },
    restoreRevision: versionRestorer((id, revision, options) => call(itemPath(id) + '/revisions/' + revision + '/restore', options)),
    async comments(id, signal) {
      // Replies, filters and suggestion counts all consume the same thread
      // list. Never return a partial list as a complete conversation.
      const path = itemPath(id) + '/comments';
      const accountId = getAccountId();
      const comments = [], cursors = new Set();
      let after = null;
      do {
        signal?.throwIfAborted();
        const page = await call(path + (after ? '?after=' + after : ''), { signal });
        if (accountId !== getAccountId() || page?.itemId !== id || !Array.isArray(page.comments) || page.comments.length > 400)
          throw Error('Invalid app response.');
        comments.push(...page.comments);
        after = page.after == null ? null : checkedId(page.after);
        if (after && (after !== page.comments.at(-1)?.id || cursors.has(after))) throw Error('Invalid app response.');
        if (after) cursors.add(after);
      } while (after);
      return { itemId: id, comments };
    },
    addComment(id, { body, blockId = null, kind = 'comment', parentId = null }, signal) {
      return call(itemPath(id) + '/comments', { method: 'POST', body: command({ body, blockId, kind, parentId }), signal });
    },
    editComment(commentId, body, signal) {
      return call(root + '/comments/' + encodeURIComponent(checkedId(commentId)), { method: 'PATCH', body: command({ body }), signal });
    },
    deleteComment(commentId, signal) {
      return call(root + '/comments/' + encodeURIComponent(checkedId(commentId)), { method: 'DELETE', body: command({}), signal });
    },
    resolveComment(commentId, resolved, signal) {
      return call(root + '/comments/' + encodeURIComponent(checkedId(commentId)) + '/resolve', { method: 'POST', body: command({ resolved }), signal });
    },
    assignComment(commentId, assigneeUid, signal) {
      return call(root + '/comments/' + encodeURIComponent(checkedId(commentId)) + '/assign', { method: 'POST', body: command({ assigneeUid }), signal });
    },
    reactComment(commentId, emoji, signal) {
      return call(root + '/comments/' + encodeURIComponent(checkedId(commentId)) + '/reactions', { method: 'POST', body: command({ emoji }), signal });
    },
    acceptSuggestion(commentId, expectedRevision, signal) {
      return call(root + '/comments/' + encodeURIComponent(checkedId(commentId)) + '/accept', { method: 'POST', body: command({ expectedRevision }), signal });
    },
    decideInlineSuggestion(id, suggestionId, decision, expectedRevision, signal) {
      return call(itemPath(id) + '/suggestions/' + encodeURIComponent(String(suggestionId)) + '/decision', {
        method: 'POST', body: command({ decision, expectedRevision }), signal,
      });
    },
    collabTicket(id, signal) {
      return call(itemPath(id) + '/collab-ticket', { method: 'POST', body: command({}), signal });
    },
    evaluateSheets(sheets, signal) {
      return call(root + '/sheets/evaluate', { method: 'POST', body: { sheets }, signal });
    },
    publishForm(id, published, signal) {
      return call(itemPath(id) + '/publish', { method: 'POST', body: command({ published }), signal });
    },
    formResponderLink(itemId, signal) {
      return call(itemPath(itemId) + '/responder-link', { method: 'POST', body: command({}), signal });
    },
    submitForm(id, answers, signal) {
      return call(itemPath(id) + '/responses', { method: 'POST', body: command({ answers }), signal });
    },
    myFormResponse(id, signal) { return call(itemPath(id) + '/responses/mine', { signal }); },
    formResponses(id, signal) { return call(itemPath(id) + '/responses', { signal }); },
    updateFormResponse(itemId, responseId, fields, signal) {
      return call(itemPath(itemId) + '/responses/' + encodeURIComponent(checkedId(responseId)), {
        method: 'PATCH', body: command({ ...fields }), signal,
      });
    },
    deleteFormResponse(itemId, responseId, signal) {
      return call(itemPath(itemId) + '/responses/' + encodeURIComponent(checkedId(responseId)), {
        method: 'DELETE', body: command({}), signal,
      });
    },
    deleteAllFormResponses(itemId, signal) {
      return call(itemPath(itemId) + '/responses', { method: 'DELETE', body: command({}), signal });
    },
    async formCsv(id, signal) {
      return call(itemPath(id) + '/export.csv', { signal, readResponse: async response => ({ blob: await response.blob(), filename: 'form.csv' }) });
    },
    async sheetCsv(id, signal) {
      return call(itemPath(id) + '/sheets/export.csv', { signal, readResponse: async response => ({ blob: await response.blob(), filename: 'sheet.csv' }) });
    },
    calendarEvents(params = {}, signal) {
      const query = new URLSearchParams();
      if (params.start) query.set('start', params.start);
      if (params.end) query.set('end', params.end);
      return call(root + '/calendar/events' + (query.size ? '?' + query : ''), { signal });
    },
    createEvent(fields, signal) {
      const payload = {
        title: fields.title, description: fields.description || '', location: fields.location || '', meetingUrl: fields.meetingUrl || '',
        startsAt: fields.startsAt, endsAt: fields.endsAt, allDay: Boolean(fields.allDay), timezone: fields.timezone || 'UTC',
        recurrence: fields.recurrence ?? null, reminderMinutes: fields.reminderMinutes ?? null, attendeeEmails: fields.attendeeEmails || [],
      };
      // Older deployed servers reject unknown/empty colour fields. Only send a colour when one is selected.
      if (fields.color != null && fields.color !== '') payload.color = fields.color;
      // Likewise keep the optional Meet link out of older server payloads until it is chosen.
      if (fields.meetingId) payload.meetingId = checkedId(fields.meetingId);
      return call(root + '/calendar/events', { method: 'POST', body: command(payload), signal });
    },
    updateEvent(id, fields, signal) {
      return call(root + '/calendar/events/' + encodeURIComponent(checkedId(id)), { method: 'PATCH', body: command(fields), signal });
    },
    deleteEvent(id, { scope = 'series', instanceDate = null } = {}, signal) {
      return call(root + '/calendar/events/' + encodeURIComponent(checkedId(id)), { method: 'DELETE', body: command({ scope, instanceDate }), signal });
    },
    rsvpEvent(id, status, signal) {
      return call(root + '/calendar/events/' + encodeURIComponent(checkedId(id)) + '/rsvp', { method: 'POST', body: command({ status }), signal });
    },
    async calendarIcs(params, signal) {
      const query = new URLSearchParams();
      if (params.start) query.set('start', params.start);
      if (params.end) query.set('end', params.end);
      return call(root + '/calendar/export.ics' + (query.size ? '?' + query : ''), { signal, readResponse: async response => ({ blob: await response.blob() }) });
    },
    taskLists(signal) { return call(root + '/tasks/lists', { signal }); },
    createTaskList(name, color, signal) {
      return call(root + '/tasks/lists', { method: 'POST', body: command({ name, color }), signal });
    },
    tasks(params = {}, signal) {
      const query = new URLSearchParams();
      if (params.listId) query.set('listId', params.listId);
      if (params.view) query.set('view', params.view);
      if (params.q) query.set('q', params.q);
      return call(root + '/tasks' + (query.size ? '?' + query : ''), { signal });
    },
    createTask(fields, signal) {
      const payload = {
        listItemId: fields.listItemId, title: fields.title, notes: fields.notes || '', dueAt: fields.dueAt ?? null,
        priority: fields.priority ?? 4,
        assignedEmail: fields.assignedEmail || null, parentId: fields.parentId ?? null, recurrence: fields.recurrence ?? null,
      };
      // Omit optional fields at their default so older servers that do not know them still accept creation.
      if (fields.starred === true) payload.starred = true;
      if (Array.isArray(fields.labels) && fields.labels.length) payload.labels = fields.labels;
      if (typeof fields.allDay === 'boolean') payload.allDay = fields.allDay;
      if (fields.repeatEndType !== undefined) payload.repeatEndType = fields.repeatEndType;
      if (fields.repeatEndDate !== undefined) payload.repeatEndDate = fields.repeatEndDate;
      if (fields.repeatEndCount !== undefined) payload.repeatEndCount = fields.repeatEndCount;
      if (Array.isArray(fields.attachments) && fields.attachments.length) payload.attachments = fields.attachments;
      return call(root + '/tasks', { method: 'POST', body: command(payload), signal });
    },
    updateTask(id, fields, signal) {
      return call(root + '/tasks/' + encodeURIComponent(checkedId(id)), { method: 'PATCH', body: command(fields), signal });
    },
    completeTask(id, completed, signal) {
      return call(root + '/tasks/' + encodeURIComponent(checkedId(id)) + '/complete', { method: 'POST', body: command({ completed }), signal });
    },
    deleteTask(id, signal) {
      return call(root + '/tasks/' + encodeURIComponent(checkedId(id)), { method: 'DELETE', body: command({}), signal });
    },
    messageContacts(signal) { return call(root + '/messages/contacts', { signal }); },
    messageSearch(q, signal) { return call(root + '/messages/search?q=' + encodeURIComponent(q), { signal }); },
    conversations(signal) { return call(root + '/messages/conversations', { signal }); },
    createConversation({ kind, title = '', memberEmails = [] }, signal) {
      return call(root + '/messages/conversations', { method: 'POST', body: command({ kind, title, memberEmails }), signal });
    },
    messages(conversationId, { before = null } = {}, signal) {
      const query = before ? '?before=' + encodeURIComponent(before) : '';
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/messages' + query, { signal });
    },
    sendMessage(conversationId, { body = '', replyToId = null, attachmentItemId = null, attachmentItemIds = [] }, signal) {
      const payload = { body, replyToId, attachmentItemId };
      if (Array.isArray(attachmentItemIds) && attachmentItemIds.length) payload.attachmentItemIds = attachmentItemIds.map(id => checkedId(id));
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/messages', {
        method: 'POST', body: command(payload), signal,
      });
    },
    messageMentions(signal) { return call(root + '/messages/mentions', { signal }); },
    starredMessages(signal) { return call(root + '/messages/starred', { signal }); },
    pinnedMessages(conversationId, signal) {
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/pinned', { signal });
    },
    markConversationUnread(conversationId, messageId = null, signal) {
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/unread', {
        method: 'POST', body: command(messageId ? { messageId: checkedId(messageId) } : {}), signal,
      });
    },
    messageThread(messageId, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/thread', { signal });
    },
    followMessageThread(messageId, following, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/follow', {
        method: 'POST', body: command({ following }), signal,
      });
    },
    markMessageThreadRead(messageId, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/thread/read', {
        method: 'POST', body: command({}), signal,
      });
    },
    starMessage(messageId, starred, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/star', {
        method: 'POST', body: command({ starred: Boolean(starred) }), signal,
      });
    },
    pinMessage(messageId, pinned, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/pin', {
        method: 'POST', body: command({ pinned: Boolean(pinned) }), signal,
      });
    },
    forwardMessage(messageId, conversationId, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/forward', {
        method: 'POST', body: command({ conversationId: checkedId(conversationId) }), signal,
      });
    },
    updateConversation(conversationId, fields, signal) {
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)), { method: 'PATCH', body: command(fields), signal });
    },
    muteConversation(conversationId, muted, signal) {
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/mute', { method: 'POST', body: command({ muted }), signal });
    },
    markConversationRead(conversationId, signal) {
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/read', { method: 'POST', body: command({}), signal });
    },
    leaveConversation(conversationId, signal) {
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/leave', { method: 'POST', body: command({}), signal });
    },
    editMessage(messageId, body, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)), { method: 'PATCH', body: command({ body }), signal });
    },
    deleteMessage(messageId, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)), { method: 'DELETE', body: command({}), signal });
    },
    toggleReaction(messageId, emoji, signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/reactions', { method: 'POST', body: command({ emoji }), signal });
    },
    reportMessage(messageId, reason, note = '', signal) {
      return call(root + '/messages/messages/' + encodeURIComponent(checkedId(messageId)) + '/report', { method: 'POST', body: command({ reason, note }), signal });
    },
    meetings(signal) { return call(root + '/meetings', { signal }); },
    createMeeting(fields, signal) {
      const payload = {
        title: fields.title, scheduledAt: fields.scheduledAt ?? null, waitingRoom: Boolean(fields.waitingRoom), inviteeEmails: fields.inviteeEmails || [],
      };
      // Optional Calendar linkage: either link an existing event or create the
      // event atomically with the meeting when the server supports it.
      if (fields.eventId) payload.eventId = checkedId(fields.eventId);
      if (fields.calendarEvent && typeof fields.calendarEvent === 'object') {
        const event = fields.calendarEvent;
        payload.calendarEvent = {
          title: event.title || fields.title || '', startsAt: event.startsAt, endsAt: event.endsAt,
          timezone: event.timezone || 'UTC', description: event.description || '', location: event.location || '',
          attendeeEmails: event.attendeeEmails || [], allDay: Boolean(event.allDay),
          ...(event.origin ? { origin: event.origin } : {}),
        };
      }
      return call(root + '/meetings', { method: 'POST', body: command(payload), signal });
    },
    meeting(id, signal) { return call(root + '/meetings/' + encodeURIComponent(checkedId(id)), { signal }); },
    joinMeeting(id, code = null, signal) {
      return call(root + '/meetings/' + encodeURIComponent(checkedId(id)) + '/join', { method: 'POST', body: command({ code }), signal });
    },
    admitMeetingParticipant(id, uid, signal) {
      return call(root + '/meetings/' + encodeURIComponent(checkedId(id)) + '/admit/' + encodeURIComponent(uid), { method: 'POST', body: command({}), signal });
    },
    leaveMeeting(id, signal) {
      return call(root + '/meetings/' + encodeURIComponent(checkedId(id)) + '/leave', { method: 'POST', body: command({}), signal });
    },
    endMeeting(id, signal) {
      return call(root + '/meetings/' + encodeURIComponent(checkedId(id)) + '/end', { method: 'POST', body: command({}), signal });
    },
    sendMeetingMessage(id, body, signal) {
      return call(root + '/meetings/' + encodeURIComponent(checkedId(id)) + '/messages', { method: 'POST', body: command({ body }), signal });
    },
    setMeetingHand(id, raised, signal) {
      return call(root + '/meetings/' + encodeURIComponent(checkedId(id)) + '/hand', { method: 'POST', body: command({ raised: Boolean(raised) }), signal });
    },
  };
  return client;
}

import { createAuthTransport } from '../api/firebase/authTransport.js';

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

export function createWorkspaceAppsClient({ getAccountId, workspaceId, request = transport }) {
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
    if (app) query.set('app', app);
    if (limit != null) query.set('limit', String(limit));
    if (after) query.set('after', after);
    const endpoint = files ? '/workspaces/' + encodeURIComponent(workspaceId) + '/files/activity' : root + '/activity';
    const path = endpoint + (query.size ? '?' + query : '');
    const result = await request(path, { accountId, beforeSend, signal });
    beforeSend();
    const page = readActivity(result);
    if (files && (result.storageLocation !== 'computer' || page.items.some(row => row.app !== 'files'))) throw Error('Invalid computer activity.');
    return page;
  };
  const client = {
    activity: (params, signal) => activity(false, params, signal),
    computerActivity: (params, signal) => activity(true, params, signal),
    appList(app, params = {}, signal) {
      const query = new URLSearchParams();
      if (params.q) query.set('q', params.q);
      return call(root + '/' + encodeURIComponent(app) + '/items' + (query.size ? '?' + query : ''), { signal });
    },
    appCreate(app, name, content = null, signal, parentId = null) {
      return call(root + '/' + encodeURIComponent(app) + '/items', { method: 'POST', body: command({ name, content, ...(parentId ? { parentId } : {}) }), signal });
    },
    detail(id, signal) { return call(itemPath(id), { signal }); },
    save(id, content, expectedRevision, signal) {
      return call(itemPath(id), { method: 'PUT', body: command({ content, expectedRevision }), signal });
    },
    revisions(id, signal) { return call(itemPath(id) + '/revisions', { signal }); },
    restoreRevision(id, revision, signal) {
      return call(itemPath(id) + '/revisions/' + encodeURIComponent(String(revision)) + '/restore', { method: 'POST', body: command({}), signal });
    },
    comments(id, signal) { return call(itemPath(id) + '/comments', { signal }); },
    addComment(id, { body, blockId = null, kind = 'comment', parentId = null }, signal) {
      return call(itemPath(id) + '/comments', { method: 'POST', body: command({ body, blockId, kind, parentId }), signal });
    },
    resolveComment(commentId, resolved, signal) {
      return call(root + '/comments/' + encodeURIComponent(checkedId(commentId)) + '/resolve', { method: 'POST', body: command({ resolved }), signal });
    },
    evaluateSheets(sheets, signal) {
      return call(root + '/sheets/evaluate', { method: 'POST', body: { sheets }, signal });
    },
    publishForm(id, published, signal) {
      return call(itemPath(id) + '/publish', { method: 'POST', body: command({ published }), signal });
    },
    submitForm(id, answers, signal) {
      return call(itemPath(id) + '/responses', { method: 'POST', body: command({ answers }), signal });
    },
    myFormResponse(id, signal) { return call(itemPath(id) + '/responses/mine', { signal }); },
    formResponses(id, signal) { return call(itemPath(id) + '/responses', { signal }); },
    async formCsv(id, signal) {
      return call(itemPath(id) + '/export.csv', { signal, readResponse: async response => ({ blob: await response.blob(), filename: 'form.csv' }) });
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
        color: fields.color ?? null,
      };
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
      return call(root + '/tasks', { method: 'POST', body: command({
        listItemId: fields.listItemId, title: fields.title, notes: fields.notes || '', dueAt: fields.dueAt ?? null,
        priority: fields.priority ?? 4, starred: fields.starred === true, labels: fields.labels || [],
        assignedEmail: fields.assignedEmail || null, parentId: fields.parentId ?? null, recurrence: fields.recurrence ?? null,
      }), signal });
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
    sendMessage(conversationId, { body = '', replyToId = null, attachmentItemId = null }, signal) {
      return call(root + '/messages/conversations/' + encodeURIComponent(checkedId(conversationId)) + '/messages', {
        method: 'POST', body: command({ body, replyToId, attachmentItemId }), signal,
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
      return call(root + '/meetings', { method: 'POST', body: command({
        title: fields.title, scheduledAt: fields.scheduledAt ?? null, waitingRoom: Boolean(fields.waitingRoom), inviteeEmails: fields.inviteeEmails || [],
      }), signal });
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

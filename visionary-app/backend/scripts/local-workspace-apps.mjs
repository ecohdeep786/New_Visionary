// Loopback development only. The caller performs the same verified personal
// workspace, CSRF, account, and request-budget checks as computer File.
import { requireBackend } from './local-files.database.mjs';
const { localCollaboration, validBinding } = await import('./local-collaboration.mjs' + new URL(import.meta.url).search);

const { HttpException } = requireBackend('@nestjs/common');
const reject = (status, code, message) => new HttpException({ code, message }, status);
const malformed = () => reject(400, 'invalid_app_request', 'Check the workspace request.');
const unavailable = () => reject(404, 'app_route_unavailable', 'Workspace route unavailable.');
const unsupported = () => reject(501, 'feature_unavailable', 'This feature needs a connected service.');

// No discovery or reflection. Each entry is an explicit method, path, service,
// method name, then optional query argument (before the JSON body).
const routes = [
  ['POST', 'classroom-documents/:id', 'classroom', 'attach'],
  ['GET', 'classroom-documents/:id/:id', 'classroom', 'read'],
  ['DELETE', 'classroom-documents/:id/:id', 'classroom', 'revoke'],
  ['GET', 'activity', 'native', 'activity', true],
  ['GET', 'directory', 'native', 'directory', true],
  ['GET', ':app/items', 'native', 'list', true],
  ['POST', ':app/items', 'native', 'create'],
  ['POST', 'sheets/evaluate', 'native', 'evaluateSheets'],
  ['GET', 'items/:id', 'native', 'detail'],
  ['POST', 'items/:id/collab-ticket', 'native', 'collabTicket'],
  ['PUT', 'items/:id', 'native', 'save'],
  ['GET', 'items/:id/media/:id', 'native', 'embeddedMedia'],
  ['POST', 'items/:id/rename', 'native', 'rename'],
  ['POST', 'items/:id/trash', 'native', 'trash'],
  ['POST', 'items/:id/restore', 'native', 'restore'],
  ['DELETE', 'items/:id', 'native', 'deleteForever'],
  ['DELETE', 'trash', 'native', 'emptyTrash', true],
  ['GET', 'items/:id/revisions', 'native', 'revisions'],
  ['POST', 'items/:id/revisions/:id/restore', 'native', 'restoreRevision'],
  ['GET', 'items/:id/comments', 'native', 'comments', true],
  ['POST', 'items/:id/comments', 'native', 'addComment'],
  ['PATCH', 'comments/:id', 'native', 'editComment'],
  ['DELETE', 'comments/:id', 'native', 'deleteComment'],
  ['POST', 'comments/:id/assign', 'native', 'assignComment'],
  ['POST', 'comments/:id/reactions', 'native', 'reactComment'],
  ['POST', 'comments/:id/resolve', 'native', 'resolveComment'],
  ['POST', 'comments/:id/accept', 'native', 'acceptSuggestion'],
  ['POST', 'items/:id/suggestions/:id/decision', 'native', 'decideInlineSuggestion'],
  ['POST', 'items/:id/publish', 'native', 'publishForm'],
  ['POST', 'items/:id/responder-link', 'native', 'formResponderLink'],
  ['POST', 'items/:id/responses', 'native', 'submitForm'],
  ['GET', 'items/:id/responses/mine', 'native', 'myFormResponse'],
  ['GET', 'items/:id/responses', 'native', 'formResponses'],
  ['PATCH', 'items/:id/responses/:id', 'native', 'updateFormResponse'],
  ['DELETE', 'items/:id/responses/:id', 'native', 'deleteFormResponse'],
  ['DELETE', 'items/:id/responses', 'native', 'deleteAllFormResponses'],
  ['GET', 'items/:id/export.csv', 'native', 'exportFormCsv'],
  ['GET', 'items/:id/sheets/export.csv', 'native', 'exportSheetCsv'],
  ['GET', 'calendar/events', 'calendar', 'listEvents', true],
  ['POST', 'calendar/events', 'calendar', 'createEvent'],
  ['PATCH', 'calendar/events/:id', 'calendar', 'updateEvent'],
  ['DELETE', 'calendar/events/:id', 'calendar', 'deleteEvent'],
  ['POST', 'calendar/events/:id/rsvp', 'calendar', 'rsvpEvent'],
  ['GET', 'calendar/export.ics', 'calendar', 'exportIcs', true],
  ['GET', 'tasks/lists', 'tasks', 'lists'],
  ['POST', 'tasks/lists', 'tasks', 'createList'],
  ['GET', 'tasks', 'tasks', 'tasks', true],
  ['POST', 'tasks', 'tasks', 'createTask'],
  ['PATCH', 'tasks/:id', 'tasks', 'updateTask'],
  ['POST', 'tasks/:id/complete', 'tasks', 'completeTask'],
  ['DELETE', 'tasks/:id', 'tasks', 'deleteTask'],
  ['GET', 'messages/contacts', 'messages', 'contacts'],
  ['GET', 'messages/search', 'messages', 'search', true],
  ['GET', 'messages/conversations', 'messages', 'conversations'],
  ['POST', 'messages/conversations', 'messages', 'createConversation'],
  ['GET', 'messages/conversations/:id/messages', 'messages', 'messages', true],
  ['POST', 'messages/conversations/:id/messages', 'messages', 'sendMessage'],
  ['PATCH', 'messages/conversations/:id', 'messages', 'updateConversation'],
  ['POST', 'messages/conversations/:id/mute', 'messages', 'muteConversation'],
  ['POST', 'messages/conversations/:id/read', 'messages', 'markRead'],
  ['POST', 'messages/conversations/:id/leave', 'messages', 'leaveConversation'],
  ['PATCH', 'messages/messages/:id', 'messages', 'editMessage'],
  ['DELETE', 'messages/messages/:id', 'messages', 'deleteMessage'],
  ['POST', 'messages/messages/:id/reactions', 'messages', 'toggleReaction'],
  ['POST', 'messages/messages/:id/report', 'messages', 'reportMessage'],
  ['GET', 'messages/mentions', 'messages', 'mentions', true],
  ['GET', 'messages/starred', 'messages', 'starred'],
  ['GET', 'messages/conversations/:id/pinned', 'messages', 'pinnedMessages'],
  ['POST', 'messages/conversations/:id/unread', 'messages', 'markUnread'],
  ['GET', 'messages/messages/:id/thread', 'messages', 'thread', true],
  ['POST', 'messages/messages/:id/thread/read', 'messages', 'markThreadRead'],
  ['POST', 'messages/messages/:id/follow', 'messages', 'setThreadFollow'],
  ['POST', 'messages/messages/:id/star', 'messages', 'toggleMessageStar'],
  ['POST', 'messages/messages/:id/pin', 'messages', 'toggleMessagePin'],
  ['POST', 'messages/messages/:id/forward', 'messages', 'forwardMessage'],
  ['GET', 'meetings/:id/signal', 'meetings', 'signalRead', true],
  ['POST', 'meetings/:id/signal', 'meetings', 'signalWrite'],
  ['GET', 'meetings', 'meetings', 'list'],
  ['POST', 'meetings', 'meetings', 'create'],
  ['POST', 'meetings/lookup', 'meetings', 'lookup'],
  ['GET', 'meetings/:id', 'meetings', 'detail'],
  ['PATCH', 'meetings/:id', 'meetings', 'update'],
  ['DELETE', 'meetings/:id', 'meetings', 'remove'],
  ['POST', 'meetings/:id/participants', 'meetings', 'addParticipants'],
  ['POST', 'meetings/:id/messages', 'meetings', 'sendChat'],
  ['POST', 'meetings/:id/hand', 'meetings', 'setHand'],
  ['POST', 'meetings/:id/join', 'meetings', 'join'],
  ['POST', 'meetings/:id/admit/:id', 'meetings', 'admit'],
  ['POST', 'meetings/:id/deny/:id', 'meetings', 'deny'],
  ['POST', 'meetings/:id/remove/:id', 'meetings', 'removeParticipant'],
  ['POST', 'meetings/:id/hands/:id/lower', 'meetings', 'lowerHand'],
  ['POST', 'meetings/:id/leave', 'meetings', 'leave'],
  ['POST', 'meetings/:id/end', 'meetings', 'end'],
].map(([method, path, service, action, query]) => ({ method, parts: path.split('/'), service, action, query }));

const apps = new Set(['documents', 'sheets', 'slides', 'notes', 'forms', 'projects', 'canvas']);
const decode = part => {
  let value;
  try { value = decodeURIComponent(part); } catch { throw malformed(); }
  if (!/^[a-zA-Z0-9_:@.~\-]{1,160}$/.test(value) || value === '.' || value === '..') throw malformed();
  return value;
};

export function appRoute(req) {
  if (typeof req.url !== 'string' || req.url.length > 8192) throw malformed();
  const match = /^\/api\/workspaces\/([^/?]+)\/apps\/([^?#]+?)\/?(?:\?([^#]*))?$/.exec(req.url);
  if (!match) throw unavailable();
  const workspace = decode(match[1]);
  const parts = match[2].split('/').map(decode);
  const route = routes.find(row => row.method === req.method && row.parts.length === parts.length &&
    row.parts.every((part, i) => part === ':id' || (part === ':app' ? apps.has(parts[i]) : part === parts[i])));
  if (!route) throw unavailable();
  const args = parts.filter((_, index) => route.parts[index].startsWith(':'));
  const query = Object.create(null);
  for (const [key, value] of new URLSearchParams(match[3])) {
    if (!route.query || Object.hasOwn(query, key)) throw malformed();
    query[key] = value;
  }
  if (route.query) args.push(query);
  return { workspace, service: route.service, action: route.action, args };
}

function output(service, result, canShare, collab) {
  if (service !== 'native' || !result?.capabilities) return result;
  return {
    ...result,
    capabilities: {
      ...result.capabilities,
      collab: collab && result.capabilities.collab === true,
      share: canShare && result.capabilities.share === true,
      commentAssignment: canShare && result.capabilities.commentAssignment === true,
    },
  };
}

// Student and Teacher have distinct HTTP adapters in one process. Share only
// ephemeral room state for that exact File installation. Every request uses
// its own verified actor, rate limit and current database membership.
const channels = new Map();

export function localApps(authority, directory, files, installation = Symbol()) {
  const { WorkspaceNativeService } = requireBackend('./dist/src/workspace-apps/workspace-native.service.js');
  const { WorkspaceCalendarService } = requireBackend('./dist/src/workspace-apps/workspace-calendar.service.js');
  const { WorkspaceTasksService } = requireBackend('./dist/src/workspace-apps/workspace-tasks.service.js');
  const { WorkspaceMessagesService } = requireBackend('./dist/src/workspace-apps/workspace-messages.service.js');
  const { WorkspaceMeetingsService } = requireBackend('./dist/src/workspace-apps/workspace-meetings.service.js');
  const { MeetingSignalChannel } = requireBackend('./dist/src/workspace-apps/workspace-meetings.signaling.js');
  const { WorkspaceCollabHub } = requireBackend('./dist/src/workspace-apps/workspace-collab.hub.js');
  if (typeof MeetingSignalChannel !== 'function') throw unsupported();
  if (!channels.has(installation)) channels.set(installation, {
    channel: new MeetingSignalChannel(), hub: new WorkspaceCollabHub(), count: 0,
  });
  const shared = channels.get(installation);
  const collaboration = localCollaboration(shared.hub, authority);
  const services = {
    native: new WorkspaceNativeService(authority, directory, files, shared.hub),
    calendar: new WorkspaceCalendarService(authority, directory),
    tasks: new WorkspaceTasksService(authority, directory),
    messages: new WorkspaceMessagesService(authority, directory),
    meetings: new WorkspaceMeetingsService(authority, directory),
  };
  shared.count++;
  const dispatch = async (route, user, input, res, send, sessionId) => {
    const { service, action, args } = route;
    if (!user.canShare && (service === 'messages' || service === 'meetings' ||
        ['rsvpEvent', 'assignComment', 'formResponderLink', 'collabTicket'].includes(action) ||
        (service === 'calendar' && input?.attendeeEmails?.length) || (service === 'tasks' && input?.assignedEmail))) {
      throw reject(403, 'local_sharing_restricted', 'Sharing requires verified adult accounts on this computer.');
    }
    const actor = { uid: user.uid, workspaceId: user.workspaceId };
    const canCollaborate = user.canShare && validBinding(sessionId);
    if (action === 'collabTicket') {
      if (!canCollaborate) throw unsupported();
      const result = await services.native.collabTicket({ ...actor, sessionId }, args[0]);
      return collaboration.remember(result, user);
    }
    if (action === 'signalRead') {
      await shared.channel.read(services.meetings, actor, args[0], args[1],
        (status, data) => { if (!res.destroyed && !res.writableEnded) send(res, status, data); },
        close => res.destroyed ? close() : res.once('close', close));
      return;
    }
    if (action === 'signalWrite') {
      const data = await shared.channel.write(services.meetings, actor, args[0], input);
      return send(res, 200, data);
    }
    if (typeof services[service][action] !== 'function') throw unsupported();
    const result = await services[service][action](actor, ...args, ...(input === undefined ? [] : [input]));
    const media = action === 'embeddedMedia';
    const ics = action === 'exportIcs';
    if (media || ics || action === 'exportFormCsv' || action === 'exportSheetCsv') {
      const bytes = media ? result.bytes : Buffer.from(ics ? result : result.csv);
      const filename = media ? result.name : ics ? 'visionary-calendar.ics' : result.filename;
      res.statusCode = 200;
      res.setHeader('Content-Type', media ? result.mimeType : (ics ? 'text/calendar' : 'text/csv') + '; charset=utf-8');
      res.setHeader('Content-Length', String(bytes.length));
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
      res.setHeader('Content-Disposition', (media ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(filename));
      res.end(bytes);
      return;
    }
    return output(service, result, user.canShare, canCollaborate);
  };
  dispatch.upgrade = collaboration.upgrade;
  dispatch.close = () => {
    collaboration.stop();
    if (--shared.count === 0) {
      channels.delete(installation);
      shared.channel.stop();
      shared.hub.stop();
    }
  };
  return dispatch;
}

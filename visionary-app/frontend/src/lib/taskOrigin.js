// Task notes can be edited, copied or imported. Only interpret exact Visionary
// routes. The destination still has to authorize the current account.
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const valid = id => typeof id === 'string' && uuid.test(id);

export function taskOrigin({ projectId, conversationId, messageId } = {}) {
  if (valid(projectId)) return '/dashboard/projects?item=' + projectId;
  if (valid(conversationId) && valid(messageId)) return '/dashboard/messages?c=' + conversationId + '&m=' + messageId;
  return '';
}

export function readTaskOrigin(notes) {
  if (typeof notes !== 'string') return null;
  const line = notes.split(/\r?\n/).at(-1);
  if (!line.startsWith('/dashboard/')) return null;
  const query = new URLSearchParams(line.slice(line.indexOf('?') + 1));
  const projectId = query.get('item');
  const path = taskOrigin({ projectId, conversationId: query.get('c'), messageId: query.get('m') });
  return path && path === line ? { path, label: projectId ? 'Open project' : 'Open message' } : null;
}

export function taskDescription(notes) {
  const origin = readTaskOrigin(notes);
  if (!origin) return notes || '';
  return notes.slice(0, -origin.path.length).replace(/\r?\n$/, '');
}

export function taskNotesWithOrigin(text, origin) {
  const suffix = origin?.path || '';
  const available = suffix ? 3999 - suffix.length : 4000;
  return [String(text ?? '').slice(0, available), suffix].filter(Boolean).join('\n');
}

export function taskDestination(result, listId) {
  const id = result?.task?.id || result?.id;
  if (!valid(listId) || !valid(id)) return '';
  return '/dashboard/tasks?list=' + listId + '&task=' + id;
}

export function messageTask({ title, listId, lists, conversationId, messageId }) {
  const notes = taskOrigin({ conversationId, messageId });
  const name = typeof title === 'string' && title.trim();
  if (!notes || !name || name.length > 200 || !valid(listId) || !Array.isArray(lists) ||
    !lists.some(list => list?.id === listId && ['owner', 'editor'].includes(list.capability))) return null;
  return { title: name, notes, listItemId: listId };
}

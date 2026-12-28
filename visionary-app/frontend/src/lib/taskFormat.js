// Pure task helpers for the minimal task list: local date/time conversion,
// relative due labels, sorting, ordering, recurrence mapping, repeat ends,
// all-day dates, list ordering, assignee display, attachment metadata and
// payload shaping. Legacy priority and labels remain hidden from the
// Google-parity Task UI; assignment maps to the server's assignedEmail field.

export const TASK_RECURRENCES = ['daily', 'weekly', 'monthly', 'yearly'];
export const TASK_REPEAT_END_TYPES = ['never', 'on', 'after'];
export const RECURRENCE_UNIT_KEYS = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
export const TASK_SORTS = [
  { id: 'my-order', label: 'My order' },
  { id: 'date', label: 'Date', dataKey: 'dueAt' },
  { id: 'deadline', label: 'Deadline', dataKey: 'deadlineAt', requiresData: true },
  { id: 'starred-recently', label: 'Starred recently', dataKey: 'starredAt', requiresData: true },
  { id: 'title', label: 'Title' },
];

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function dateKeyLocal(date) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return '';
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

export function addLocalDays(date, days) {
  const base = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(base.getTime())) return new Date(base);
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, 12, 0, 0, 0);
  return next;
}

export function toLocalDateValue(iso) {
  if (!iso) return '';
  const value = new Date(iso);
  if (!Number.isFinite(value.getTime())) return '';
  return dateKeyLocal(value);
}

export function toLocalTimeValue(iso) {
  if (!iso) return '';
  const value = new Date(iso);
  if (!Number.isFinite(value.getTime())) return '';
  return `${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
}

// Date-only tasks are stored at local midnight with an explicit all-day flag;
// legacy servers without the flag still receive the historical 09:00 default.
export function fromLocalDateOnly(date) {
  if (!date || !DATE_ONLY_PATTERN.test(String(date))) return null;
  const [year, month, day] = String(date).split('-').map(Number);
  const value = new Date(year, month - 1, day, 0, 0, 0, 0);
  return Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

export function fromLocalDateTime(date, time = '09:00') {
  if (!date) return null;
  const value = new Date(`${date}T${time || '09:00'}:00`);
  return Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

export function dueValueForInput(date, time = '', allDay = false) {
  if (!date) return null;
  if (allDay) return fromLocalDateOnly(date);
  return fromLocalDateTime(date, time || '09:00');
}

export function isTaskOverdue(task, now = new Date()) {
  if (!task || task.completedAt || !task.dueAt) return false;
  const due = new Date(task.dueAt);
  const base = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(due.getTime()) || !Number.isFinite(base.getTime())) return false;
  if (task.allDay) return dateKeyLocal(due) < dateKeyLocal(base);
  return due.getTime() < base.getTime();
}

export function formatTaskDue(dueAt, locale = 'en', allDay = false) {
  if (!dueAt) return '';
  const value = new Date(dueAt);
  if (!Number.isFinite(value.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale || 'en', allDay ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' }).format(value);
  } catch {
    return value.toISOString();
  }
}

// Due chips read relatively ("Today", "46 weeks ago"). Compare local calendar
// days so a task due earlier today is not called "yesterday".
export function relativeDueLabel(dueAt, now = new Date(), locale = 'en') {
  if (!dueAt) return '';
  const due = new Date(dueAt);
  const base = now instanceof Date ? now : new Date(now);
  if (!Number.isFinite(due.getTime()) || !Number.isFinite(base.getTime())) return '';
  const dueDay = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const baseDay = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const days = Math.round((dueDay.getTime() - baseDay.getTime()) / 86400000);
  const useWeeks = Math.abs(days) >= 14;
  const value = useWeeks ? Math.round(days / 7) : days;
  const unit = useWeeks ? 'week' : 'day';
  try {
    return new Intl.RelativeTimeFormat(locale || 'en', { numeric: 'auto', style: 'long' }).format(value, unit);
  } catch {
    if (value === 0) return 'today';
    if (value === 1) return 'tomorrow';
    if (value === -1) return 'yesterday';
    return value > 0 ? `in ${value} ${unit}s` : `${-value} ${unit}s ago`;
  }
}

export function cleanTaskTitle(value) {
  return String(value ?? '').trim().slice(0, 200);
}

export function recurrenceSelectValue(value) {
  return TASK_RECURRENCES.includes(value) ? value : 'none';
}

export function recurrencePatchValue(value) {
  return TASK_RECURRENCES.includes(value) ? value : null;
}

export function recurrenceUnitKey(value) {
  return RECURRENCE_UNIT_KEYS[value] || '';
}

export function taskRepeatEnd(task) {
  if (!task || !TASK_RECURRENCES.includes(task.recurrence)) return { type: 'never', date: '', count: '' };
  const type = TASK_REPEAT_END_TYPES.includes(task.repeatEndType) ? task.repeatEndType : 'never';
  if (type === 'on') {
    const date = DATE_ONLY_PATTERN.test(String(task.repeatEndDate || '')) ? String(task.repeatEndDate) : '';
    return date ? { type: 'on', date, count: '' } : { type: 'never', date: '', count: '' };
  }
  if (type === 'after') {
    const count = Number(task.repeatEndCount);
    if (Number.isInteger(count) && count >= 1 && count <= 999) return { type: 'after', date: '', count: String(count) };
    return { type: 'never', date: '', count: '' };
  }
  return { type: 'never', date: '', count: '' };
}

export function repeatEndFields(input = {}) {
  const type = TASK_REPEAT_END_TYPES.includes(input.type) ? input.type : 'never';
  if (type === 'on') {
    const date = String(input.date || '');
    if (!DATE_ONLY_PATTERN.test(date)) return null;
    return { repeatEndType: 'on', repeatEndDate: date, repeatEndCount: null };
  }
  if (type === 'after') {
    const count = Number(input.count);
    if (!Number.isInteger(count) || count < 1 || count > 999) return null;
    return { repeatEndType: 'after', repeatEndDate: null, repeatEndCount: count };
  }
  return { repeatEndType: 'never', repeatEndDate: null, repeatEndCount: null };
}

export function supportsTaskOrder(tasks) {
  return Array.isArray(tasks) && tasks.length > 0 && tasks.every(task => Number.isFinite(task?.position));
}

export function moveTaskInOrder(ids, activeId, targetId) {
  const order = Array.isArray(ids) ? ids.filter((id, index, list) => list.indexOf(id) === index) : [];
  const from = order.indexOf(activeId);
  const to = order.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return order;
  const next = order.slice();
  next.splice(from, 1);
  next.splice(to, 0, activeId);
  return next;
}

export function reorderPositionPatches(tasks, orderedIds) {
  const byId = new Map((Array.isArray(tasks) ? tasks : []).map(task => [task?.id, task]));
  const patches = [];
  (Array.isArray(orderedIds) ? orderedIds : []).forEach((id, index) => {
    const task = byId.get(id);
    if (!task || task.canEdit === false) return;
    const position = index + 1;
    if (Number(task.position) !== position) patches.push({ id, position });
  });
  return patches;
}

export function moveListToFirstPatch(lists, listId) {
  const rows = Array.isArray(lists) ? lists : [];
  const list = rows.find(row => row?.id === listId);
  if (!list || rows[0]?.id === listId) return null;
  const revision = Number(list.revision);
  if (!Number.isFinite(revision) || revision < 1) return null;
  const positions = rows.map(row => Number(row?.position)).filter(Number.isFinite);
  const first = positions.length ? Math.min(...positions) : 0;
  return {
    id: list.id,
    content: { color: list.color || '#0071e3', position: first - 1 },
    expectedRevision: revision,
  };
}

export function taskAttachmentIds(attachments) {
  const out = [];
  for (const entry of Array.isArray(attachments) ? attachments : []) {
    const id = typeof entry === 'string' ? entry : entry?.itemId;
    if (typeof id === 'string' && id && !out.includes(id)) out.push(id);
  }
  return out;
}

export function removeTaskAttachment(attachments, itemId) {
  return (Array.isArray(attachments) ? attachments : []).filter(entry => (typeof entry === 'string' ? entry : entry?.itemId) !== itemId);
}

export const TASK_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function cleanTaskAssigneeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return email || null;
}

export function isValidTaskEmail(value) {
  return TASK_EMAIL_PATTERN.test(String(value ?? '').trim());
}

export function taskAssignedToAccount(task, account) {
  if (!task) return false;
  const uid = typeof account?.id === 'string' ? account.id : '';
  const email = String(account?.email || '').trim().toLowerCase();
  // A stored account ID takes precedence over an address that can change
  // owners. Older assignments may carry only the email address.
  if (task.assignedUid != null && task.assignedUid !== '') return Boolean(uid && task.assignedUid === uid);
  return Boolean(email && task.assignedEmail && String(task.assignedEmail).trim().toLowerCase() === email);
}

// Starred-like pseudo-list: keep tasks assigned to the viewer plus the
// subtasks of those top-level tasks. Mirrors the server's view=assigned
// selection so an older server that ignores the view cannot leak tasks.
export function assignedTaskView(tasks, account) {
  const list = Array.isArray(tasks) ? tasks : [];
  const ids = new Set(list.map(task => task?.id).filter(Boolean));
  const topIds = new Set(list
    .filter(task => task && (!task.parentId || !ids.has(task.parentId)) && taskAssignedToAccount(task, account))
    .map(task => task.id));
  return list.filter(task => task && (topIds.has(task.id) || (task.parentId && topIds.has(task.parentId))));
}

// URL ?list= selection for deep links: honor a valid list id (or pseudo-list),
// otherwise fall back to the task's own list when the lookup found it.
export function resolveTaskListSelection({ lists = [], listParam = '', taskId = '', lookupTasks = [] } = {}) {
  const rows = (Array.isArray(lists) ? lists : []).filter(list => list?.id);
  const param = String(listParam || '');
  if (param === 'starred' || param === 'assigned') return param;
  if (param && rows.some(list => list.id === param)) return param;
  if (taskId) {
    const match = (Array.isArray(lookupTasks) ? lookupTasks : []).find(task => task?.id === taskId && task.listItemId);
    if (match && rows.some(list => list.id === match.listItemId)) return match.listItemId;
  }
  return rows[0]?.id || '';
}

// Normalize either the shared workspace directory ({ people }) or the Chat
// contacts fallback ({ contacts }) into one picker-friendly shape.
export function taskPeopleFromResponse(data) {
  const rows = Array.isArray(data?.people) ? data.people : Array.isArray(data?.contacts) ? data.contacts : Array.isArray(data) ? data : [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const email = String(row.email || '').trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({
      uid: typeof row.uid === 'string' ? row.uid : '',
      email,
      displayName: String(row.displayName || row.name || '').trim(),
      photoURL: typeof row.photoURL === 'string' ? row.photoURL : (typeof row.photoUrl === 'string' ? row.photoUrl : ''),
      self: row.self === true,
    });
  }
  return out;
}

export function filterTaskPeople(people, query = '', excludeEmail = '') {
  const term = String(query || '').trim().toLowerCase();
  const excluded = cleanTaskAssigneeEmail(excludeEmail) || '';
  const local = term.split('@')[0];
  return (Array.isArray(people) ? people : []).filter(person => {
    if (!person || !person.email) return false;
    if (excluded && String(person.email).toLowerCase() === excluded) return false;
    if (!term) return true;
    const email = String(person.email).toLowerCase();
    const name = String(person.displayName || '').toLowerCase();
    return email.includes(term) || name.includes(term)
      || (local.length > 1 && (name.includes(local) || email.includes(local)));
  }).slice(0, 20);
}

export function taskPersonInitials(name, email = '') {
  const label = String(name || '').trim();
  if (label) {
    const parts = label.split(/\s+/).filter(Boolean);
    if (parts.length > 1) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return label.slice(0, 2).toUpperCase();
  }
  const local = String(email || '').trim().split('@')[0].replace(/[._-]+/g, ' ').trim();
  if (!local) return '?';
  const parts = local.split(/\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : local.slice(0, 2)).toUpperCase();
}

export function taskAssigneeInfo(task, people = [], account = null) {
  const uid = typeof task?.assignedUid === 'string' ? task.assignedUid : '';
  const email = String(task?.assignedEmail || '').trim().toLowerCase();
  if (!uid && !email) return null;
  const list = Array.isArray(people) ? people : [];
  const match = list.find(person => uid ? person?.uid === uid
    : email && String(person?.email || '').trim().toLowerCase() === email) || null;
  const isSelf = taskAssignedToAccount(task, account);
  const fallbackName = isSelf ? String(account?.displayName || account?.full_name || account?.name || '').trim() : '';
  const displayName = String(match?.displayName || fallbackName || '').trim();
  const resolvedEmail = String(match?.email || (isSelf && account?.email) || email).trim().toLowerCase();
  const photoURL = match?.photoURL || (isSelf && typeof account?.photoURL === 'string' ? account.photoURL : '');
  return {
    uid, email: resolvedEmail, displayName, photoURL, isSelf,
    label: displayName || resolvedEmail,
    initials: taskPersonInitials(displayName, resolvedEmail),
  };
}

export function formatTaskAttachmentSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB'];
  let size = value;
  let unit = -1;
  do { size /= 1024; unit += 1; } while (size >= 1024 && unit < units.length - 1);
  return `${size >= 10 ? Math.round(size) : size.toFixed(1).replace(/\.0$/, '')} ${units[unit]}`;
}

export function formatTaskAttachmentMeta(attachment = {}) {
  const parts = [];
  const mime = String(attachment.mimeType || '').trim();
  if (mime) parts.push(mime);
  const size = formatTaskAttachmentSize(attachment.sizeBytes);
  if (size) parts.push(size);
  return parts.join(' · ');
}

function taskTime(value) {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function positionOf(task) {
  return Number.isFinite(Number(task?.position)) ? Number(task.position) : 0;
}

function compareMyOrder(a, b) {
  const position = positionOf(a) - positionOf(b);
  if (position !== 0) return position;
  const createdA = taskTime(a?.createdAt);
  const createdB = taskTime(b?.createdAt);
  if (createdA == null && createdB == null) return 0;
  if (createdA == null) return 1;
  if (createdB == null) return -1;
  return createdA - createdB;
}

function nullableAsc(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a - b;
}

function nullableDesc(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return b - a;
}

// Deadline and "Starred recently" need backend data (deadlineAt / starredAt).
// They stay hidden until a task actually carries those fields.
export function supportedTaskSorts(tasks = []) {
  const list = Array.isArray(tasks) ? tasks : [];
  return TASK_SORTS
    .filter(option => !option.requiresData || list.some(task => task && task[option.dataKey] != null))
    .map(option => option.id);
}

export function sortTasks(tasks, sort = 'my-order') {
  const rows = (Array.isArray(tasks) ? tasks : []).map((task, index) => ({ task, index }));
  const mode = TASK_SORTS.some(option => option.id === sort) ? sort : 'my-order';
  rows.sort((left, right) => {
    let order = 0;
    if (mode === 'date') order = nullableAsc(taskTime(left.task?.dueAt), taskTime(right.task?.dueAt));
    else if (mode === 'deadline') order = nullableAsc(taskTime(left.task?.deadlineAt), taskTime(right.task?.deadlineAt));
    else if (mode === 'starred-recently') order = nullableDesc(taskTime(left.task?.starredAt), taskTime(right.task?.starredAt));
    else if (mode === 'title') order = String(left.task?.title || '').localeCompare(String(right.task?.title || ''), undefined, { numeric: true, sensitivity: 'base' });
    if (order !== 0) return order;
    const base = compareMyOrder(left.task, right.task);
    return base !== 0 ? base : left.index - right.index;
  });
  return rows.map(row => row.task);
}

// Creation payload intentionally contains only minimal task fields. Optional
// repeat-end, all-day, attachment and assignee fields are added only when the
// caller supplies them (and the server advertises support for them).
export function taskCreateFields(input = {}, listItemId = '') {
  const title = cleanTaskTitle(input.title);
  if (!title || !listItemId) return null;
  const out = {
    listItemId,
    title,
    notes: String(input.notes ?? '').slice(0, 4000),
    dueAt: input.dueAt ?? null,
    starred: input.starred === true,
    parentId: input.parentId || null,
    recurrence: recurrencePatchValue(input.recurrence),
  };
  if (input.assignedEmail !== undefined && input.assignedEmail !== null && String(input.assignedEmail).trim()) {
    const email = cleanTaskAssigneeEmail(input.assignedEmail);
    if (email) out.assignedEmail = email;
  }
  if (input.allDay === true) out.allDay = true;
  if (input.repeatEndType !== undefined && out.recurrence) {
    out.repeatEndType = TASK_REPEAT_END_TYPES.includes(input.repeatEndType) ? input.repeatEndType : 'never';
    if (out.repeatEndType === 'on' && input.repeatEndDate) out.repeatEndDate = String(input.repeatEndDate);
    if (out.repeatEndType === 'after' && Number.isInteger(Number(input.repeatEndCount))) out.repeatEndCount = Number(input.repeatEndCount);
  }
  if (Array.isArray(input.attachments) && input.attachments.length) out.attachments = taskAttachmentIds(input.attachments).map(itemId => ({ itemId }));
  return out;
}

// Partial update payload: only the editable fields (plus position/list moves,
// restore, repeat ends, all-day, attachments and assignee when supplied).
// Legacy priority/labels are never sent by the Google-parity page.
export function taskUpdateFields(input = {}) {
  const out = {};
  const has = key => Object.prototype.hasOwnProperty.call(input, key);
  if (has('title')) {
    const title = cleanTaskTitle(input.title);
    if (title) out.title = title;
  }
  if (has('notes')) out.notes = String(input.notes ?? '').slice(0, 4000);
  if (has('dueAt')) out.dueAt = input.dueAt || null;
  if (has('starred')) out.starred = input.starred === true;
  if (has('parentId')) out.parentId = input.parentId || null;
  if (has('recurrence')) out.recurrence = recurrencePatchValue(input.recurrence);
  if (has('position')) out.position = Number(input.position);
  if (has('listItemId') && input.listItemId) out.listItemId = String(input.listItemId);
  if (has('restore')) out.restore = input.restore === true;
  if (has('allDay')) out.allDay = input.allDay === true;
  if (has('assignedEmail')) out.assignedEmail = cleanTaskAssigneeEmail(input.assignedEmail);
  if (has('repeatEndType')) {
    out.repeatEndType = TASK_REPEAT_END_TYPES.includes(input.repeatEndType) ? input.repeatEndType : 'never';
  }
  if (has('repeatEndDate')) out.repeatEndDate = input.repeatEndDate ? String(input.repeatEndDate) : null;
  if (has('repeatEndCount')) {
    out.repeatEndCount = input.repeatEndCount === null || input.repeatEndCount === '' || input.repeatEndCount === undefined
      ? null : Number(input.repeatEndCount);
  }
  if (has('attachments') && Array.isArray(input.attachments)) {
    out.attachments = taskAttachmentIds(input.attachments).map(itemId => ({ itemId }));
  }
  return out;
}

export function taskCreateRequestBody(fields = {}) {
  const body = {
    listItemId: fields.listItemId,
    title: fields.title,
    notes: fields.notes ?? '',
    dueAt: fields.dueAt ?? null,
    parentId: fields.parentId ?? null,
    recurrence: fields.recurrence ?? null,
  };
  if (fields.starred === true) body.starred = true;
  if (fields.assignedEmail) body.assignedEmail = cleanTaskAssigneeEmail(fields.assignedEmail);
  if (fields.allDay === true) body.allDay = true;
  if (fields.repeatEndType && fields.recurrence) {
    body.repeatEndType = fields.repeatEndType;
    if (fields.repeatEndType === 'on' && fields.repeatEndDate) body.repeatEndDate = fields.repeatEndDate;
    if (fields.repeatEndType === 'after' && fields.repeatEndCount) body.repeatEndCount = fields.repeatEndCount;
  }
  if (Array.isArray(fields.attachments) && fields.attachments.length) body.attachments = fields.attachments;
  return body;
}

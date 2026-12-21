// Pure task helpers: quick-add parsing, priority columns, labels and recurrence labels.
export const PRIORITY_LABELS = { 1: 'High', 2: 'Medium', 3: 'Low', 4: 'None' };
export const PRIORITY_COLUMNS = [1, 2, 3, 4];
export const TASK_RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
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
export function normalizeTaskLabels(labels) {
  const out = [];
  for (const item of labels || []) {
    const label = String(item || '').trim().replace(/^#/, '').slice(0, 30);
    if (label && !out.includes(label)) out.push(label);
    if (out.length >= 10) break;
  }
  return out;
}
export function parseLabelsText(text) {
  return normalizeTaskLabels(String(text || '').split(','));
}
export function parseQuickTask(input, now = new Date()) {
  const text = String(input || '').trim();
  if (!text) return null;
  let priority = 4;
  let dueDate = null;
  const labels = [];
  const titleWords = [];
  for (const token of text.split(/\s+/)) {
    const lower = token.toLowerCase();
    if (lower === 'today') { dueDate = dateKeyLocal(now); continue; }
    if (lower === 'tomorrow') { dueDate = dateKeyLocal(addLocalDays(now, 1)); continue; }
    if (lower === 'nextweek' || lower === 'next-week') { dueDate = dateKeyLocal(addLocalDays(now, 7)); continue; }
    if (token.startsWith('#')) {
      const rest = token.slice(1).split(',').map(part => part.trim()).filter(Boolean);
      for (const item of rest) {
        const label = item.slice(0, 30);
        if (label && !labels.includes(label) && labels.length < 10) labels.push(label);
      }
      continue;
    }
    if (token.startsWith('!')) {
      const flag = lower.slice(1);
      if (flag === '1' || flag === 'high' || flag === 'urgent') { priority = 1; continue; }
      if (flag === '2' || flag === 'medium') { priority = 2; continue; }
      if (flag === '3' || flag === 'low') { priority = 3; continue; }
      if (flag === '4' || flag === 'none') { priority = 4; continue; }
    }
    titleWords.push(token);
  }
  const title = titleWords.join(' ').trim().slice(0, 200);
  if (!title) return null;
  return { title, priority, dueDate, labels };
}
export function groupTasksByPriority(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  return PRIORITY_COLUMNS.map(priority => ({ priority, label: PRIORITY_LABELS[priority], tasks: list.filter(task => (Number(task?.priority) || 4) === priority) }));
}
export function recurrenceLabelKey(recurrence) {
  if (recurrence === 'daily') return 'Daily';
  if (recurrence === 'weekly') return 'Weekly';
  if (recurrence === 'yearly') return 'Yearly';
  return 'Monthly';
}
export function boardColumns() { return PRIORITY_COLUMNS.map(priority => ({ priority, label: PRIORITY_LABELS[priority] })); }

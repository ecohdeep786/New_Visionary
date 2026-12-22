// Pure Projects helpers: milestone progress, health updates, roadmap ordering and timing states.
export const PROJECT_STATUSES = ['active', 'paused', 'done'];
export const PROJECT_HEALTH = ['on-track', 'at-risk', 'off-track'];

export function projectProgress(milestones) {
  const list = Array.isArray(milestones) ? milestones : [];
  const done = list.filter(milestone => milestone?.done === true).length;
  const total = list.length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

export function sortedProjectUpdates(updates) {
  return (Array.isArray(updates) ? [...updates] : [])
    .map((update, index) => ({ update, index, time: Number.isFinite(Date.parse(update?.createdAt || '')) ? Date.parse(update.createdAt) : 0 }))
    .sort((left, right) => right.time - left.time || left.index - right.index)
    .map(row => row.update);
}

export function latestProjectHealth(updates) {
  const health = sortedProjectUpdates(updates)[0]?.health;
  return PROJECT_HEALTH.includes(health) ? health : 'on-track';
}

export function sortedRoadmapMilestones(milestones) {
  return (Array.isArray(milestones) ? milestones : [])
    .map((milestone, index) => ({ milestone, index }))
    .sort((left, right) => {
      const leftDue = String(left.milestone?.due || ''); const rightDue = String(right.milestone?.due || '');
      if (leftDue && rightDue && leftDue !== rightDue) return leftDue < rightDue ? -1 : 1;
      if (leftDue && !rightDue) return -1;
      if (!leftDue && rightDue) return 1;
      return left.index - right.index;
    })
    .map(row => row.milestone);
}

export function localDateKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return '';
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}

export function milestoneTiming(milestone, todayKey = localDateKey()) {
  if (milestone?.done) return 'done';
  const due = typeof milestone?.due === 'string' ? milestone.due : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !todayKey) return 'none';
  if (due < todayKey) return 'overdue';
  if (due === todayKey) return 'today';
  return 'upcoming';
}

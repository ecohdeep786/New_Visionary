import { validProjectFiles } from './agentFiles.js';

// Pure Projects helpers: milestone progress, health updates, roadmap ordering,
// timing states, overview cards, export/summary text and task hand-off fields.
export const PROJECT_STATUSES = ['active', 'paused', 'done'];
export const PROJECT_STATUS_LABELS = Object.freeze({ active: 'Active', paused: 'Paused', done: 'Done' });
export const PROJECT_HEALTH = ['on-track', 'at-risk', 'off-track'];
export const PROJECT_HEALTH_LABELS = Object.freeze({ 'on-track': 'On track', 'at-risk': 'At risk', 'off-track': 'Off track' });
export const MILESTONE_TIMING_LABELS = Object.freeze({ done: 'Done', overdue: 'Overdue', today: 'Today', upcoming: 'Upcoming', none: 'No due date' });
export const PROJECT_ARTIFACT_KINDS = Object.freeze(['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']);
export const PROJECT_SORTS = Object.freeze([
  { id: 'updated', label: 'Recently updated' },
  { id: 'name', label: 'Name' },
  { id: 'progress', label: 'Progress' },
  { id: 'due', label: 'Next due' },
]);

const DEFAULT_LABELS = Object.freeze({
  project: 'Project',
  summary: 'Summary',
  status: 'Status',
  progress: 'Milestones complete',
  health: 'Health',
  milestones: 'Milestones',
  updates: 'Project updates',
  links: 'Links',
  artifacts: 'Artifacts',
  notes: 'Working notes',
  file: 'File',
  workspaceItem: 'Workspace item',
  nextMilestone: 'Next milestone',
  untitledMilestone: 'Untitled milestone',
});

function mergedLabels(options = {}) {
  return { ...DEFAULT_LABELS, ...(options.labels || {}) };
}
function mergedValues(fallback, values) {
  return { ...fallback, ...(values || {}) };
}
export function isValidMilestoneDue(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidProjectLinkUrl(value) {
  if (typeof value !== 'string') return false;
  const url = value.trim();
  if (!url || url.length > 2000 || !/^(https?:|mailto:)/i.test(url)) return false;
  if (/^mailto:/i.test(url)) return true;
  try { new URL(url); return true; } catch { return false; }
}

export function normalizeProjectContent(content, fallbackTitle = '') {
  const source = content && typeof content === 'object' && !Array.isArray(content) ? content : {};
  const title = typeof source.title === 'string' && source.title.trim()
    ? source.title.trim().slice(0, 180)
    : (typeof fallbackTitle === 'string' ? fallbackTitle.trim().slice(0, 180) : '');
  const summary = typeof source.summary === 'string' ? source.summary.slice(0, 2000) : '';
  const notes = typeof source.notes === 'string' ? source.notes.slice(0, 12000) : '';
  const status = PROJECT_STATUSES.includes(source.status) ? source.status : 'active';

  const milestones = (Array.isArray(source.milestones) ? source.milestones : []).map((milestone, index) => {
    if (!milestone || typeof milestone !== 'object') return null;
    const id = typeof milestone.id === 'string' && milestone.id && milestone.id.length <= 100 ? milestone.id : `milestone-${index + 1}`;
    const milestoneTitle = typeof milestone.title === 'string' ? milestone.title.slice(0, 200) : '';
    const due = isValidMilestoneDue(milestone.due) ? milestone.due : '';
    return { id, title: milestoneTitle, due, done: milestone.done === true };
  }).filter(Boolean).slice(0, 100);

  const links = (Array.isArray(source.links) ? source.links : []).map((link, index) => {
    if (!link || typeof link !== 'object') return null;
    const label = typeof link.label === 'string' ? link.label.slice(0, 120) : '';
    const url = typeof link.url === 'string' ? link.url.trim() : '';
    if (!label.trim() || !isValidProjectLinkUrl(url)) return null;
    const id = typeof link.id === 'string' && link.id && link.id.length <= 100 ? link.id : `link-${index + 1}`;
    return { id, label, url: url.slice(0, 2000) };
  }).filter(Boolean).slice(0, 50);

  const artifacts = (Array.isArray(source.artifacts) ? source.artifacts : []).map(artifact => {
    if (!artifact || typeof artifact !== 'object') return null;
    const id = typeof artifact.id === 'string' && artifact.id && artifact.id.length <= 100 ? artifact.id : '';
    const name = typeof artifact.name === 'string' ? artifact.name.slice(0, 200) : '';
    const kind = String(artifact.kind || '');
    if (!id || !name || !PROJECT_ARTIFACT_KINDS.includes(kind)) return null;
    const mimeType = typeof artifact.mimeType === 'string' ? artifact.mimeType.slice(0, 120) : null;
    return { id, name, kind, mimeType };
  }).filter(Boolean).slice(0, 100);

  const updates = (Array.isArray(source.updates) ? source.updates : []).map((update, index) => {
    if (!update || typeof update !== 'object') return null;
    const text = typeof update.text === 'string' ? update.text.slice(0, 2000) : '';
    const createdAt = typeof update.createdAt === 'string' && Number.isFinite(Date.parse(update.createdAt)) ? update.createdAt : '';
    if (!text.trim() || !createdAt) return null;
    const id = typeof update.id === 'string' && update.id && update.id.length <= 100 ? update.id : `update-${index + 1}`;
    const health = PROJECT_HEALTH.includes(update.health) ? update.health : 'on-track';
    return { id, text, health, createdAt };
  }).filter(Boolean).slice(0, 200);

  const files=source.buildFiles;
  return { title, summary, status, milestones, links, artifacts, updates, notes,
    ...(validProjectFiles(files) && files['index.html']?.trim() && {buildFiles:{...files}}) };
}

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

export function nextOpenMilestone(milestones) {
  return sortedRoadmapMilestones(milestones).find(milestone => milestone && !milestone.done) || null;
}

export function overdueMilestoneCount(milestones, todayKey = localDateKey()) {
  return (Array.isArray(milestones) ? milestones : []).filter(milestone => milestoneTiming(milestone, todayKey) === 'overdue').length;
}

export function projectMatchesQuery(content, query) {
  if (!content || typeof content !== 'object') return false;
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!needle) return true;
  const project = normalizeProjectContent(content);
  const haystack = [
    project.title, project.summary, project.notes,
    ...project.milestones.map(milestone => milestone.title),
    ...project.links.flatMap(link => [link.label, link.url]),
    ...project.artifacts.map(artifact => artifact.name),
    ...project.updates.map(update => update.text),
  ].join(' ').toLowerCase();
  return needle.split(/\s+/).filter(Boolean).every(token => haystack.includes(token));
}

export function projectCardSummary(item, detail, todayKey = localDateKey()) {
  const itemName = typeof item?.name === 'string' && item.name
    ? item.name
    : (typeof detail?.item?.name === 'string' ? detail.item.name : '');
  const content = normalizeProjectContent(detail?.content ?? null, itemName);
  const nextMilestone = nextOpenMilestone(content.milestones);
  const progress = projectProgress(content.milestones);
  const capability = item?.capability || detail?.item?.capability || 'viewer';
  const shared = Boolean(item?.shared ?? detail?.item?.shared);
  const detailError = Boolean(detail?.detailError);
  const detailLoaded = Boolean(detail && typeof detail === 'object' && !detailError);
  const editable = detailLoaded && detail.capabilities
    ? detail.capabilities.edit !== false
    : Boolean(!shared && ['owner', 'editor'].includes(capability));
  return {
    id: item?.id || detail?.item?.id || '',
    name: content.title || itemName,
    summary: content.summary,
    status: content.status,
    health: latestProjectHealth(content.updates),
    progress,
    overdue: overdueMilestoneCount(content.milestones, todayKey),
    nextMilestone,
    nextTiming: nextMilestone ? milestoneTiming(nextMilestone, todayKey) : 'none',
    counts: {
      milestones: content.milestones.length,
      links: content.links.length,
      artifacts: content.artifacts.length,
      updates: content.updates.length,
    },
    updatedAt: item?.updatedAt || detail?.updatedAt || '',
    shared,
    capability,
    editable,
    detailLoaded,
    detailError,
    content,
  };
}

export function projectStatusCounts(cards) {
  const counts = { all: 0, active: 0, paused: 0, done: 0 };
  for (const card of Array.isArray(cards) ? cards : []) {
    counts.all += 1;
    const status = PROJECT_STATUSES.includes(card?.status) ? card.status : 'active';
    counts[status] += 1;
  }
  return counts;
}

export function sortProjectCards(cards, sort = 'updated', locale = 'en') {
  const rows = (Array.isArray(cards) ? cards : []).map((card, index) => ({ card, index }));
  const time = value => (Number.isFinite(Date.parse(value || '')) ? Date.parse(value) : 0);
  const byUpdated = (left, right) => time(right.card?.updatedAt) - time(left.card?.updatedAt) || left.index - right.index;
  const dueOf = card => {
    if (isValidMilestoneDue(card?.nextMilestone?.due) && !card.nextMilestone?.done) return card.nextMilestone.due;
    if (isValidMilestoneDue(card?.nextDue)) return card.nextDue;
    return '';
  };
  const percentOf = card => {
    if (Number.isFinite(card?.progress?.percent)) return card.progress.percent;
    if (Number.isFinite(card?.percent)) return card.percent;
    return 0;
  };
  rows.sort((left, right) => {
    const a = left.card || {};
    const b = right.card || {};
    if (sort === 'name') {
      const byName = String(a.name || a.title || '').localeCompare(String(b.name || b.title || ''), locale || 'en', { sensitivity: 'base' });
      return byName || byUpdated(left, right);
    }
    if (sort === 'progress') return percentOf(b) - percentOf(a) || byUpdated(left, right);
    if (sort === 'due') {
      const leftDue = dueOf(a);
      const rightDue = dueOf(b);
      if (leftDue && rightDue && leftDue !== rightDue) return leftDue < rightDue ? -1 : 1;
      if (leftDue && !rightDue) return -1;
      if (!leftDue && rightDue) return 1;
      return byUpdated(left, right);
    }
    return byUpdated(left, right);
  });
  return rows.map(row => row.card);
}

export function projectFilename(title) {
  const base = String(title || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-+$/g, '');
  return `${base || 'visionary-project'}.md`;
}

export function projectMarkdown(content, options = {}) {
  const project = normalizeProjectContent(content, options.fallbackTitle || '');
  const labels = mergedLabels(options);
  const statusValues = mergedValues(PROJECT_STATUS_LABELS, options.statusValues);
  const healthValues = mergedValues(PROJECT_HEALTH_LABELS, options.healthValues);
  const timingValues = mergedValues(MILESTONE_TIMING_LABELS, options.timingValues);
  const progress = projectProgress(project.milestones);
  const health = latestProjectHealth(project.updates);
  const todayKey = options.todayKey || localDateKey();
  const lines = [`# ${project.title || labels.project}`, ''];
  if (project.summary.trim()) lines.push(project.summary.trim(), '');
  lines.push(`- **${labels.status}:** ${statusValues[project.status] || project.status}`);
  lines.push(`- **${labels.progress}:** ${progress.percent}% (${progress.done}/${progress.total})`);
  lines.push(`- **${labels.health}:** ${healthValues[health] || health}`);
  if (project.milestones.length) {
    lines.push('', `## ${labels.milestones}`);
    for (const milestone of project.milestones) {
      const timing = milestoneTiming(milestone, todayKey);
      const timingText = timingValues[timing] || timing;
      const suffix = milestone.due ? `${milestone.due} · ${timingText}` : timingText;
      lines.push(`- [${milestone.done ? 'x' : ' '}] ${milestone.title || labels.untitledMilestone} — ${suffix}`);
    }
  }
  if (project.updates.length) {
    lines.push('', `## ${labels.updates}`);
    for (const update of sortedProjectUpdates(project.updates)) {
      const when = typeof options.formatDate === 'function' ? options.formatDate(update.createdAt) : update.createdAt;
      const updateHealth = PROJECT_HEALTH.includes(update.health) ? update.health : 'on-track';
      lines.push(`### ${healthValues[updateHealth] || updateHealth}${when ? ` · ${when}` : ''}`, update.text, '');
    }
  }
  if (project.links.length) {
    lines.push('', `## ${labels.links}`);
    for (const link of project.links) lines.push(`- [${link.label}](${link.url})`);
  }
  if (project.artifacts.length) {
    lines.push('', `## ${labels.artifacts}`);
    for (const artifact of project.artifacts) lines.push(`- ${artifact.name} (${artifact.kind === 'file' ? labels.file : labels.workspaceItem})`);
  }
  if (project.notes.trim()) lines.push('', `## ${labels.notes}`, '', project.notes.trim());
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function projectSummaryText(content, options = {}) {
  const project = normalizeProjectContent(content, options.fallbackTitle || '');
  const labels = mergedLabels(options);
  const statusValues = mergedValues(PROJECT_STATUS_LABELS, options.statusValues);
  const healthValues = mergedValues(PROJECT_HEALTH_LABELS, options.healthValues);
  const timingValues = mergedValues(MILESTONE_TIMING_LABELS, options.timingValues);
  const progress = projectProgress(project.milestones);
  const health = latestProjectHealth(project.updates);
  const todayKey = options.todayKey || localDateKey();
  const lines = [project.title || labels.project];
  lines.push(`${labels.status}: ${statusValues[project.status] || project.status}`);
  lines.push(`${labels.progress}: ${typeof options.progressText === 'string' && options.progressText ? options.progressText : `${progress.done} of ${progress.total} (${progress.percent}%)`}`);
  lines.push(`${labels.health}: ${healthValues[health] || health}`);
  if (project.summary.trim()) lines.push('', project.summary.trim());
  const next = nextOpenMilestone(project.milestones);
  if (next) {
    const timing = milestoneTiming(next, todayKey);
    const timingText = timingValues[timing] || timing;
    lines.push('', `${labels.nextMilestone}: ${next.title || labels.untitledMilestone}${next.due ? ` — ${next.due} · ${timingText}` : ` — ${timingText}`}`);
  }
  return lines.join('\n').trim();
}

export function milestoneTaskFields(milestone, projectName = '', listItemId = '') {
  if (typeof listItemId !== 'string' || !listItemId) return null;
  const title = typeof milestone?.title === 'string' ? milestone.title.trim().slice(0, 200) : '';
  if (!title) return null;
  const due = isValidMilestoneDue(milestone?.due) ? milestone.due : '';
  const dueAt = due
    ? new Date(Number(due.slice(0, 4)), Number(due.slice(5, 7)) - 1, Number(due.slice(8, 10)), 9, 0, 0, 0).toISOString()
    : null;
  return {
    listItemId,
    title,
    notes: typeof projectName === 'string' ? projectName.trim().slice(0, 4000) : '',
    dueAt,
    priority: 4,
    starred: false,
    labels: [],
    assignedEmail: null,
    parentId: null,
    recurrence: null,
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceAppsCopy } from '../src/lib/workspaceAppsCopy.js';
import {
  MILESTONE_TIMING_LABELS, PROJECT_ARTIFACT_KINDS, PROJECT_HEALTH, PROJECT_HEALTH_LABELS, PROJECT_SORTS, PROJECT_STATUSES,
  PROJECT_STATUS_LABELS, isValidMilestoneDue, isValidProjectLinkUrl, latestProjectHealth, localDateKey, milestoneTaskFields,
  milestoneTiming, nextOpenMilestone, normalizeProjectContent, overdueMilestoneCount, projectCardSummary, projectFilename,
  projectMarkdown, projectMatchesQuery, projectProgress, projectStatusCounts, projectSummaryText, sortProjectCards,
  sortedProjectUpdates, sortedRoadmapMilestones,
} from '../src/lib/projectFormat.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

const rawProject = {
  title: '  Solar water project  ',
  summary: 'Heat water with sunlight',
  status: 'archived',
  notes: 'Next steps',
  milestones: [
    { id: 'm1', title: 'Prototype', due: '2026-12-31', done: false },
    { id: 'bad-date', title: 'Bad date', due: '2026-02-31', done: 'yes' },
    { title: 'Undated', due: '' },
  ],
  links: [
    { id: 'l1', label: 'Reference', url: 'https://example.test/solar' },
    { id: 'l2', label: 'Mail', url: 'mailto:team@example.test' },
    { id: 'l3', label: 'Bad', url: 'javascript:alert(1)' },
  ],
  artifacts: [
    { id: 'a1', name: 'Physics report', kind: 'document', mimeType: 'application/pdf' },
    { id: 'a2', name: 'Bad kind', kind: 'sites' },
  ],
  updates: [
    { id: 'u1', text: 'First prototype assembled', health: 'at-risk', createdAt: '2026-12-20T10:00:00.000Z' },
    { id: 'u2', text: 'Invalid', health: 'great', createdAt: 'not-a-date' },
  ],
};

test('project validation helpers mirror the persisted server contract', () => {
  assert.deepEqual(PROJECT_STATUSES, ['active', 'paused', 'done']);
  assert.deepEqual(PROJECT_HEALTH, ['on-track', 'at-risk', 'off-track']);
  assert.deepEqual(PROJECT_ARTIFACT_KINDS, ['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']);
  assert.equal(PROJECT_STATUS_LABELS.active, 'Active');
  assert.equal(PROJECT_HEALTH_LABELS['at-risk'], 'At risk');
  assert.equal(MILESTONE_TIMING_LABELS.overdue, 'Overdue');
  assert.deepEqual(PROJECT_SORTS.map(row => row.id), ['updated', 'name', 'progress', 'due']);
  assert.deepEqual(PROJECT_SORTS.map(row => row.label), ['Recently updated', 'Name', 'Progress', 'Next due']);

  assert.equal(isValidMilestoneDue('2026-12-31'), true);
  assert.equal(isValidMilestoneDue('2024-02-29'), true);
  assert.equal(isValidMilestoneDue('2026-02-31'), false);
  assert.equal(isValidMilestoneDue('2026-2-3'), false);
  assert.equal(isValidMilestoneDue(''), false);
  assert.equal(isValidMilestoneDue(null), false);
  assert.equal(isValidProjectLinkUrl('https://example.test/solar'), true);
  assert.equal(isValidProjectLinkUrl('http://example.test'), true);
  assert.equal(isValidProjectLinkUrl('mailto:team@example.test'), true);
  assert.equal(isValidProjectLinkUrl('javascript:alert(1)'), false);
  assert.equal(isValidProjectLinkUrl('ftp://example.test'), false);
  assert.equal(isValidProjectLinkUrl('https://'), false);
  assert.equal(isValidProjectLinkUrl(''), false);
  assert.equal(isValidProjectLinkUrl(null), false);
  assert.equal(isValidProjectLinkUrl('https://example.test/' + 'a'.repeat(2000)), false);
});

test('project content normalizes safely and searches across every project field', () => {
  const normalized = normalizeProjectContent(rawProject, 'Fallback');
  assert.equal(normalized.title, 'Solar water project');
  assert.equal(normalized.summary, 'Heat water with sunlight');
  assert.equal(normalized.status, 'active');
  assert.equal(normalized.notes, 'Next steps');
  assert.deepEqual(normalized.milestones, [
    { id: 'm1', title: 'Prototype', due: '2026-12-31', done: false },
    { id: 'bad-date', title: 'Bad date', due: '', done: false },
    { id: 'milestone-3', title: 'Undated', due: '', done: false },
  ]);
  assert.deepEqual(normalized.links, [
    { id: 'l1', label: 'Reference', url: 'https://example.test/solar' },
    { id: 'l2', label: 'Mail', url: 'mailto:team@example.test' },
  ]);
  assert.deepEqual(normalized.artifacts, [
    { id: 'a1', name: 'Physics report', kind: 'document', mimeType: 'application/pdf' },
  ]);
  assert.deepEqual(normalized.updates, [
    { id: 'u1', text: 'First prototype assembled', health: 'at-risk', createdAt: '2026-12-20T10:00:00.000Z' },
  ]);
  assert.deepEqual(normalizeProjectContent(null, '  My project  '), {
    title: 'My project', summary: '', status: 'active', milestones: [], links: [], artifacts: [], updates: [], notes: '',
  });
  assert.equal(normalizeProjectContent({ status: 'done', title: ' x ' }).status, 'done');
  assert.equal(normalizeProjectContent({ title: ' x ' }).title, 'x');
  assert.equal(normalizeProjectContent({ summary: 'x'.repeat(2001), notes: 'y'.repeat(12001) }).summary.length, 2000);
  assert.equal(normalizeProjectContent({ summary: 'x'.repeat(2001), notes: 'y'.repeat(12001) }).notes.length, 12000);
  const healed = normalizeProjectContent({
    updates: [{ id: 'u', text: 'Note', health: 'great', createdAt: '2026-12-20T10:00:00.000Z' }],
    artifacts: [{ id: 'a', name: 'Item', kind: 'project', mimeType: 7 }],
  });
  assert.equal(healed.updates[0].health, 'on-track');
  assert.equal(healed.artifacts[0].mimeType, null);

  assert.equal(projectMatchesQuery(normalized, ''), true);
  assert.equal(projectMatchesQuery(normalized, '   '), true);
  assert.equal(projectMatchesQuery(normalized, 'solar'), true);
  assert.equal(projectMatchesQuery(normalized, 'prototype sunlight'), true);
  assert.equal(projectMatchesQuery(normalized, 'reference'), true);
  assert.equal(projectMatchesQuery(normalized, 'physics report'), true);
  assert.equal(projectMatchesQuery(normalized, 'first prototype'), true);
  assert.equal(projectMatchesQuery(normalized, 'next steps'), true);
  assert.equal(projectMatchesQuery(normalized, 'missing'), false);
  assert.equal(projectMatchesQuery(null, 'solar'), false);
  assert.equal(projectMatchesQuery(null, ''), false);
});

test('project overview cards summarize status, health, progress, next due work and overdue milestones', () => {
  const today = '2026-12-23';
  const milestones = [
    { id: 'done', title: 'Done', due: '2026-12-01', done: true },
    { id: 'later', title: 'Later', due: '2026-12-30', done: false },
    { id: 'soon', title: 'Soon', due: '2026-12-24', done: false },
  ];
  assert.equal(nextOpenMilestone(milestones).id, 'soon');
  assert.equal(nextOpenMilestone([{ title: 'Done', done: true }]), null);
  assert.equal(overdueMilestoneCount([
    { due: '2026-12-20', done: false }, { due: '2026-12-21', done: true }, { due: '2026-12-21', done: false }, { due: '', done: false },
  ], today), 2);
  assert.equal(milestoneTiming({ due: '2026-12-20', done: false }, today), 'overdue');
  assert.equal(localDateKey(new Date(2026, 0, 5)), '2026-01-05');

  const content = {
    title: 'Solar water project', summary: 'Heat water with sunlight', status: 'paused',
    milestones: [
      { id: 'm1', title: 'Prototype', due: '2026-12-30', done: false },
      { id: 'm2', title: 'Review', due: '2026-12-20', done: false },
      { id: 'm3', title: 'Done', due: '2026-12-01', done: true },
    ],
    links: [{ id: 'l1', label: 'Reference', url: 'https://example.test/solar' }],
    artifacts: [{ id: 'a1', name: 'Physics report', kind: 'document' }],
    updates: [
      { id: 'u1', text: 'On track', health: 'on-track', createdAt: '2026-12-20T10:00:00.000Z' },
      { id: 'u2', text: 'Risk found', health: 'at-risk', createdAt: '2026-12-21T10:00:00.000Z' },
    ],
    notes: '',
  };
  const item = { id: 'p1', name: 'Solar water project', updatedAt: '2026-12-21T10:00:00.000Z', capability: 'owner', shared: false };
  const card = projectCardSummary(item, { item: { ...item, shared: false }, content, capabilities: { edit: true }, updatedAt: '2026-12-21T10:00:00.000Z' }, today);
  assert.equal(card.name, 'Solar water project');
  assert.equal(card.status, 'paused');
  assert.equal(card.health, 'at-risk');
  assert.deepEqual(card.progress, { done: 1, total: 3, percent: 33 });
  assert.equal(card.nextMilestone.id, 'm2');
  assert.equal(card.nextTiming, 'overdue');
  assert.equal(card.overdue, 1);
  assert.deepEqual(card.counts, { milestones: 3, links: 1, artifacts: 1, updates: 2 });
  assert.equal(card.editable, true);
  assert.equal(card.detailLoaded, true);
  assert.equal(card.detailError, false);
  assert.equal(latestProjectHealth(content.updates), 'at-risk');
  assert.equal(card.content.title, 'Solar water project');

  const fallbackCard = projectCardSummary({ id: 'p2', name: 'Chemistry', updatedAt: '2026-12-10T00:00:00Z', capability: 'viewer', shared: true }, null, today);
  assert.equal(fallbackCard.name, 'Chemistry');
  assert.equal(fallbackCard.detailLoaded, false);
  assert.equal(fallbackCard.detailError, false);
  assert.equal(fallbackCard.editable, false);
  assert.equal(fallbackCard.shared, true);
  assert.equal(fallbackCard.status, 'active');
  assert.equal(fallbackCard.health, 'on-track');

  const errorCard = projectCardSummary(item, { item, content: null, detailError: true }, today);
  assert.equal(errorCard.detailError, true);
  assert.equal(errorCard.detailLoaded, false);
  const readOnly = projectCardSummary(item, { item, content, capabilities: { edit: false } }, today);
  assert.equal(readOnly.editable, false);
  assert.deepEqual(projectStatusCounts([card, { status: 'active' }, { status: 'done' }, { status: 'paused' }, { status: 'neon' }, null]), {
    all: 6, active: 3, paused: 2, done: 1,
  });
  assert.deepEqual(projectProgress(content.milestones), { done: 1, total: 3, percent: 33 });
  assert.deepEqual(sortedProjectUpdates(content.updates).map(row => row.id), ['u2', 'u1']);
  assert.deepEqual(sortedRoadmapMilestones(content.milestones).map(row => row.id), ['m3', 'm2', 'm1']);
});

test('project card sorting covers updated, name, progress and next due orders', () => {
  const cards = [
    { id: 'a', name: 'Zebra', updatedAt: '2026-12-01T00:00:00.000Z', progress: { percent: 20 }, nextMilestone: { due: '2026-12-30', done: false } },
    { id: 'b', name: 'alpha', updatedAt: '2026-12-20T00:00:00.000Z', progress: { percent: 80 }, nextMilestone: null },
    { id: 'c', name: 'Beta', updatedAt: '2026-12-10T00:00:00.000Z', progress: { percent: 50 }, nextMilestone: { due: '2026-12-24', done: false } },
    { id: 'd', name: 'Delta', updatedAt: 'bad', progress: { percent: 50 }, nextDue: '2026-12-24' },
  ];
  assert.deepEqual(sortProjectCards(cards).map(card => card.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(sortProjectCards(cards, 'name').map(card => card.id), ['b', 'c', 'd', 'a']);
  assert.deepEqual(sortProjectCards(cards, 'progress').map(card => card.id), ['b', 'c', 'd', 'a']);
  assert.deepEqual(sortProjectCards(cards, 'due').map(card => card.id), ['c', 'd', 'a', 'b']);
  assert.deepEqual(sortProjectCards(cards, 'unknown').map(card => card.id), ['b', 'c', 'a', 'd']);
  assert.deepEqual(sortProjectCards(null), []);
  assert.deepEqual(sortProjectCards([]), []);
  const before = cards.map(card => card.id);
  sortProjectCards(cards, 'name');
  assert.deepEqual(cards.map(card => card.id), before);
});

test('project export, summary, filename and task hand-off helpers produce persisted-contract output', () => {
  const content = {
    title: 'Solar water project', summary: 'Heat water with sunlight', status: 'paused',
    milestones: [
      { id: 'm1', title: 'Prototype', due: '2026-12-31', done: false },
      { id: 'm2', title: 'Review', due: '2026-12-20', done: true },
    ],
    links: [{ id: 'l1', label: 'Reference', url: 'https://example.test/solar' }],
    artifacts: [{ id: 'a1', name: 'Physics report', kind: 'document' }, { id: 'a2', name: 'Raw data', kind: 'file' }],
    updates: [{ id: 'u1', text: 'Risk found', health: 'at-risk', createdAt: '2026-12-21T10:00:00.000Z' }],
    notes: 'Next steps',
  };
  const markdown = projectMarkdown(content, {
    todayKey: '2026-12-23', fallbackTitle: 'Solar', formatDate: () => 'Dec 21, 2026',
    labels: {
      status: 'Status', health: 'Health', milestones: 'Milestones', updates: 'Project updates', links: 'Links',
      artifacts: 'Artifacts', notes: 'Working notes', progress: 'Milestones complete', file: 'File', workspaceItem: 'Workspace item',
    },
    statusValues: { paused: 'Paused' }, healthValues: { 'at-risk': 'At risk' },
    timingValues: { upcoming: 'Upcoming', done: 'Done', noDue: 'No due date' },
  });
  assert.match(markdown, /^# Solar water project\n/);
  assert.ok(markdown.includes('Heat water with sunlight'));
  assert.ok(markdown.includes('- **Status:** Paused'));
  assert.ok(markdown.includes('- **Milestones complete:** 50% (1/2)'));
  assert.ok(markdown.includes('- **Health:** At risk'));
  assert.ok(markdown.includes('- [ ] Prototype — 2026-12-31 · Upcoming'));
  assert.ok(markdown.includes('- [x] Review — 2026-12-20 · Done'));
  assert.ok(markdown.includes('### At risk · Dec 21, 2026'));
  assert.ok(markdown.includes('Risk found'));
  assert.ok(markdown.includes('- [Reference](https://example.test/solar)'));
  assert.ok(markdown.includes('- Physics report (Workspace item)'));
  assert.ok(markdown.includes('- Raw data (File)'));
  assert.ok(markdown.includes('## Working notes'));
  assert.ok(markdown.includes('Next steps'));
  assert.ok(markdown.endsWith('\n'));

  const defaults = projectMarkdown({ title: 'Solo', status: 'done' }, { todayKey: '2026-12-23' });
  assert.ok(defaults.includes('# Solo'));
  assert.ok(defaults.includes('- **Status:** Done'));
  assert.ok(defaults.includes('0% (0/0)'));
  assert.equal(projectMarkdown(null).startsWith('# Project'), true);

  const summary = projectSummaryText(content, {
    todayKey: '2026-12-23', progressText: '1 of 2 milestones complete',
    labels: { nextMilestone: 'Next milestone', status: 'Status', progress: 'Milestones complete', health: 'Health' },
    statusValues: { paused: 'Paused' }, healthValues: { 'at-risk': 'At risk' }, timingValues: { upcoming: 'Upcoming' },
  });
  assert.ok(summary.startsWith('Solar water project\n'));
  assert.ok(summary.includes('Status: Paused'));
  assert.ok(summary.includes('Milestones complete: 1 of 2 milestones complete'));
  assert.ok(summary.includes('Health: At risk'));
  assert.ok(summary.includes('Heat water with sunlight'));
  assert.ok(summary.includes('Next milestone: Prototype — 2026-12-31 · Upcoming'));
  const noNext = projectSummaryText({ title: 'Done project', status: 'done', milestones: [{ id: 'm', title: 'Done', done: true }] });
  assert.equal(noNext.includes('Next milestone'), false);

  assert.equal(projectFilename('Solar water heater!'), 'solar-water-heater.md');
  assert.equal(projectFilename('   '), 'visionary-project.md');
  assert.equal(projectFilename(null), 'visionary-project.md');

  assert.equal(milestoneTaskFields({ title: '', due: '2026-12-30' }, 'Solar', 'list-1'), null);
  assert.equal(milestoneTaskFields({ title: 'Build prototype' }, 'Solar', ''), null);
  const fields = milestoneTaskFields({ title: '  Build prototype  ', due: '2026-12-30' }, '  Solar water project  ', 'list-1');
  assert.deepEqual(fields, {
    listItemId: 'list-1', title: 'Build prototype', notes: 'Solar water project',
    dueAt: new Date(2026, 11, 30, 9, 0, 0, 0).toISOString(), priority: 4, starred: false, labels: [],
    assignedEmail: null, parentId: null, recurrence: null,
  });
  assert.equal(milestoneTaskFields({ title: 'Write review', due: '2026-02-31' }, 'Solar', 'list-1').dueAt, null);
});

test('Projects keeps existing hooks, wires real server APIs and capability-gates newer controls', () => {
  const page = read('src/pages/dashboard/WorkspaceProjects.jsx');
  const format = read('src/lib/projectFormat.js');
  const client = read('src/services/workspaceAppsClient.js');
  assert.match(page, /import '@\/styles\/workspace-apps\.css';/);
  assert.ok(page.indexOf("import '@/styles/projects-visionary-material3.css';") > page.indexOf("import '@/styles/workspace-apps.css';"));
  assert.match(page, /from '@\/lib\/projectFormat'/);
  assert.doesNotMatch(page, /\bfetch\s*\(/);

  const usedClientMethods = [...new Set([...page.matchAll(/client\.([A-Za-z0-9_]+)\(/g)].map(match => match[1]))].sort();
  assert.deepEqual(usedClientMethods, ['appCreate', 'appList', 'createTask', 'detail', 'save', 'taskLists']);
  for (const method of usedClientMethods) {
    assert.match(client, new RegExp(`\\b${method}\\(`), `${method} exists on the server client`);
  }

  // Pre-existing save-race, skeleton, capability, history and picker continuity fixes stay intact.
  assert.ok(page.includes('<WorkspaceSkeleton label={t(\'Loading…\')} variant="editor" />'));
  assert.ok(page.includes('setLastSaved(json)'));
  assert.ok(page.includes("setSaveState(JSON.stringify(contentRef.current) === json ? 'saved' : 'saving')"));
  assert.ok(page.includes('if (JSON.stringify(content) === lastSaved) { if (!saving.current) setSaveState(\'saved\'); return undefined; }'));
  assert.ok(page.includes('onHistory={canHistory ?'));
  assert.ok(page.includes('onShare={capabilities.share === true ? () => setShareOpen(true) : undefined}'));
  assert.ok(page.includes('<EditorHeader capabilities={query.data.capabilities}'));
  assert.ok(page.includes('<VersionHistoryPanel canRestore={query.data.capabilities?.edit === true}'));
  assert.ok(page.includes('<FilesPickerDialog locale={locale} open={pickerOpen}'));
  assert.ok(page.includes('filter={candidate => candidate.id !== itemId && !(content.artifacts || []).some(row => row.id === candidate.id)}'));
  assert.ok(page.includes("kinds={['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']}"));
  assert.ok(page.includes("const ARTIFACT_ROUTES = {"));
  assert.ok(page.includes("project: '/dashboard/projects'"));

  for (const token of [
    'ProjectsLibrary', 'project-card', 'projects-card-grid', 'project-card-open', 'project-card-progress', 'project-card-next',
    'project-status-pill', 'projects-filter-chip', 'project-timing-pill', 'project-health-chip', 'projects-hero-meta',
    'projects-view-toggle', 'project-milestones', 'project-roadmap', 'project-milestone-due', 'project-milestone-actions',
    'project-task-btn', 'project-update-edit', 'project-update-actions', 'project-artifacts', 'project-links', 'projects-notes',
    'projects-create-dialog', 'project-task-dialog', 'project-actions-menu', 'project-more-btn', 'projects-notice',
    'Learning project', 'Question, first artifact, review and revision', 'Start with a blank {app}', 'id="apps-new-name"',
    'apps-template-option', 'apps-library-header', 'apps-library-actions', 'No matching projects', 'No projects yet',
    'Next milestone', 'Recently updated', 'Download Markdown', 'Copy summary', 'Print / PDF', 'Create task from milestone',
    'Task list', 'Add as task', 'Edit update', 'Make a copy', 'Overdue', 'Today', 'Upcoming', 'No due date', 'Done',
    'On track', 'At risk', 'Off track', 'Active', 'Paused', 'File', 'Workspace item', 'Shared', 'Milestones complete',
    'Project title', 'Summary', 'Status', 'Health', 'Share an update', 'Post update', 'Working notes', 'Attach from Files',
    'Label', 'Link label', 'Link URL', 'New milestone', 'Milestone due date', 'Add a milestone', 'Remove milestone',
    'Remove artifact', 'Remove link', 'Delete update', 'Mark milestone complete', 'Mark milestone incomplete',
  ]) {
    assert.ok(page.includes(token) || format.includes(token), `Projects exposes ${token}`);
  }
  for (const helper of [
    'PROJECT_SORTS', 'PROJECT_STATUS_LABELS', 'PROJECT_HEALTH_LABELS', 'MILESTONE_TIMING_LABELS', 'PROJECT_ARTIFACT_KINDS',
    'isValidMilestoneDue', 'isValidProjectLinkUrl', 'normalizeProjectContent', 'projectMatchesQuery', 'nextOpenMilestone',
    'overdueMilestoneCount', 'projectCardSummary', 'projectStatusCounts', 'sortProjectCards', 'projectFilename',
    'projectMarkdown', 'projectSummaryText', 'milestoneTaskFields',
  ]) {
    assert.match(format, new RegExp(`export (function|const) ${helper}\\b`), `${helper} is implemented`);
  }

  // Existing deep links, QA selectors and labels remain intact.
  for (const hook of [
    'const itemId = params.get(\'item\')', 'className="v-page v-apps-page v-apps-editor-page v-projects-page"',
    'projects-main', 'projects-header-card', 'projects-title-row', 'projects-title-input', 'projects-progress',
    'project-update-form', 'project-update-item', 'data-health={updateRow.health}', 'project-inline-form project-link-form',
    'project-artifacts', 'project-links', 'projects-notes', 'data-done={row.done || undefined}',
    'data-state={timing}', 'project-roadmap', 'Mark milestone complete', 'Remove milestone', 'Delete update',
    'Break the project into a few clear milestones.', 'Keep source links and references beside the project.',
    'Attach documents, sheets, slides, boards or files from this workspace.', 'Open Build studio', 'Post update',
    'Share an update', 'What changed since the last update?', 'Project unavailable', 'Back to list',
  ]) {
    assert.ok(page.includes(hook), `Projects keeps ${hook}`);
  }
  assert.ok(page.includes("progress.total === 1 ? '{done} of 1 milestone complete' : '{done} of {total} milestones complete'"));
  assert.ok(page.includes('role="progressbar"'));
  assert.ok(page.includes('aria-valuenow={progress.percent}'));

  // Capability gates: older staged responses hide newer controls honestly.
  assert.ok(page.includes('const editable = query.data?.capabilities?.edit !== false;'));
  assert.ok(page.includes('const canComment = capabilities.comment === true;'));
  assert.ok(page.includes('const canHistory = capabilities.history === true;'));
  assert.ok(page.includes('const canDuplicate = editable && capabilities.manage === true;'));
  assert.ok(page.includes('enabled: Boolean(editable && query.isSuccess)'));
  assert.ok(page.includes('const canCreateTasks = Boolean(editable && taskListsQuery.isSuccess && writableTaskLists.length > 0);'));
  assert.ok(page.includes("panel === 'comments' && canComment"));
  assert.ok(page.includes("panel === 'history' && canHistory"));
  assert.ok(page.includes('canComment={capabilities.comment === true} canEdit={capabilities.edit === true}'));
  assert.ok(page.includes('commentLifecycle={capabilities.commentLifecycle === true}'));
  assert.ok(page.includes('commentReactions={capabilities.commentReactions === true}'));
  assert.ok(page.includes('commentAssignment={capabilities.commentAssignment === true}'));
  assert.ok(page.includes('{canDuplicate && <DropdownMenuItem'));
  assert.ok(page.includes('{canCreateTasks && <button type="button" className="apps-icon-btn project-task-btn"'));
  assert.ok(page.includes('if (!canCreateTasks) return;'));
  assert.ok(page.includes('if (!editable)') || page.includes('disabled={!editable}'));
  assert.ok(page.includes('locale={locale}'));
  assert.ok(page.includes('resourceShare') || page.includes('ResourceShareDialog'));
  assert.ok(page.includes('CommentsPanel') && page.includes('VersionHistoryPanel'));

  // Real client-side features backed by existing APIs and persisted fields.
  for (const token of [
    'client.appList(\'projects\', {}, signal)', 'client.appCreate(\'projects\', name.trim(), content ?? null)',
    'client.appCreate(\'projects\', title, { ...content, title })', 'client.detail(item.id, signal)',
    'client.detail(card.id)', 'client.save(itemId, next, revisionRef.current)', 'client.taskLists(signal)',
    'client.createTask(fields)', 'milestoneTaskFields(taskDialog', 'navigator.clipboard.writeText(text)',
    'downloadBlob(new Blob([markdown]', 'window.print()', 'projectMarkdown(', 'projectSummaryText(',
    'projectStatusCounts(cards)', 'sortProjectCards(', 'projectMatchesQuery(card.content, queryText)',
    'beginEditUpdate', 'saveUpdateEdit', 'cancelEditUpdate', 'duplicateCard', 'duplicateProject', 'copySummary',
    'downloadMarkdown', 'openTaskDialog', 'createTaskFromMilestone', 'useQueries', 'useQueryClient',
    'data-tone={messageTone}', 'role="alert"', 'aria-pressed={statusFilter === id}',
  ]) {
    assert.ok(page.includes(token), `Projects implements ${token}`);
  }
  assert.doesNotMatch(page, /Google|google\.com|googleapis|gstatic|lorem ipsum|\bTODO\b|\bFIXME\b/i);
});

test('Material 3 Projects stylesheet keeps scoped tokens, dark mode, responsive layout and accessibility contracts', () => {
  const css = read('src/styles/projects-visionary-material3.css');
  assert.match(css, /--projects-primary: #0071e3/);
  assert.match(css, /--projects-primary-strong: #005bb5/);
  assert.match(css, /--projects-surface: #ffffff/);
  assert.match(css, /--projects-surface-container: #eef3fa/);
  assert.match(css, /--projects-radius-xl: 28px/);
  assert.match(css, /--projects-pill: 999px/);
  assert.match(css, /@supports \(color: light-dark\(white, black\)\)/);
  assert.match(css, /--projects-primary: light-dark\(#0071e3, #6cb4ff\)/);
  assert.match(css, /@supports not \(color: light-dark\(white, black\)\)/);
  assert.match(css, /\.visionary-workspace\[data-dark="true"\] \.v-projects-page/);
  assert.match(css, /body:has\(\.v-projects-page\) :is\(\.projects-create-dialog, \.project-task-dialog\)/);
  for (const token of [
    '.v-projects-page', '.projects-library-toolbar', '.projects-filter-chip', '.projects-filter-count',
    '.projects-card-grid', '.project-card', '.project-card-open', '.project-status-pill', '.project-card-progress',
    '.project-card-next', '.project-card-foot', '.project-shared-tag', '.project-card-copy', '.project-health-chip',
    '.project-timing-pill', '.projects-layout', '.projects-header-card', '.projects-title-row', '.projects-progress',
    '.projects-hero-meta', '.projects-grid', '.projects-section', '.projects-view-toggle', '.project-update-form',
    '.project-update-item', '.project-update-edit', '.project-milestones', '.project-milestones .tasks-check',
    '.project-milestone-due', '.project-milestone-actions', '.project-inline-form', '.project-roadmap',
    '.project-artifacts', '.project-links', '.projects-notes', '.projects-create-dialog', '.project-task-dialog',
    '.project-task-milestone', '.projects-notice', '@container projects', '@media (max-width: 1180px)',
    '@media (max-width: 767px)', '@media (max-width: 520px)', '@media (prefers-reduced-motion: reduce)',
    '@media (forced-colors: active)', '@media print', 'var(--ease-out-apple)', 'min-height: 44px',
  ]) {
    assert.ok(css.includes(token), `Material 3 stylesheet covers ${token}`);
  }
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none;[\s\S]*animation: none;[\s\S]*scroll-behavior: auto;/);
  assert.doesNotMatch(css, /animation:[^;]*!important/i);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*CanvasText/);
  assert.match(css, /forced-color-adjust: none/);
  assert.match(css, /outline: 2px solid Highlight/);
  assert.match(css, /@media print[\s\S]*display: none !important;/);
  assert.doesNotMatch(css, /backdrop-filter/);
  assert.match(css, /\.v-projects-page \.project-milestones li \.project-milestone-due \.v-field \{ grid-column: auto; \}/);
});

test('Projects parity keeps Visionary branding, real copy keys and no third-party marks or fake controls', () => {
  const page = read('src/pages/dashboard/WorkspaceProjects.jsx');
  const css = read('src/styles/projects-visionary-material3.css');
  const format = read('src/lib/projectFormat.js');
  assert.doesNotMatch(page + css + format, /google\.com|googleapis|gstatic|fonts\.google|Google Projects|Google Workspace|Google logo/i);
  assert.match(page, /<h1>\{t\('Projects'\)\}<\/h1>/);
  assert.match(page, /<FolderKanban/);
  assert.match(page, /<ProductAction/);
  assert.doesNotMatch(page, /\bTODO\b|\bFIXME\b|placeholder control|lorem ipsum/i);

  const copy = { en: workspaceAppsCopy('en'), hi: workspaceAppsCopy('hi'), bn: workspaceAppsCopy('bn') };
  const newKeys = [
    'Add as task', 'Copied to clipboard.', 'Copy summary', 'Could not copy to clipboard.', 'Could not duplicate project.',
    'Create task from milestone', 'Download Markdown', 'Edit update', 'Next due', 'Next milestone', 'No matching projects',
    'Progress', 'Recently updated', 'Task list', 'Turn this milestone into a task in Tasks.',
  ];
  for (const key of newKeys) {
    assert.equal(copy.en(key), key);
    assert.ok(page.includes(`t('${key}')`) || format.includes(`'${key}'`), `Projects uses copy key ${key}`);
  }
  for (const label of ['Recently updated', 'Name', 'Progress', 'Next due']) {
    assert.ok(format.includes(`label: '${label}'`), `${label} sort label is exposed for t(option.label)`);
  }
  assert.ok(page.includes('t(option.label)'));
  assert.ok(page.includes('projectCopySets(t)'));
  assert.ok(page.includes('t(progress.total === 1 ?') || page.includes('t(progress.total === 1 ? \'{done} of 1 milestone complete\''));

  for (const key of [
    'Projects', 'Plan milestones, attach artifacts and keep project work together.', 'Search {app}', 'Clear search',
    'Sort by', 'New', 'Status', 'All', 'Active', 'Paused', 'Done', 'No projects yet',
    'Create your first {app} to get started.', 'Try again', 'Could not load items.', 'Edited {when}', 'Untitled',
    'Shared', 'Make a copy', 'New project', 'Name it and choose a starting point.', 'Name', 'Template', 'Blank',
    'Start with a blank {app}', 'Learning project', 'Question, first artifact, review and revision', 'Create',
    'Creating…', 'Cancel', 'Could not create item. Try again.', 'Project title', 'Summary',
    'What are you making or investigating?', 'Milestones complete', '{done} of 1 milestone complete',
    '{done} of {total} milestones complete', 'On track', 'At risk', 'Off track', 'Project updates', 'Health',
    'Share an update', 'What changed since the last update?', 'Post update',
    'No updates yet. Post progress, risks and decisions for this project.', 'Delete update', 'Save', 'Milestones',
    'Milestone view', 'List', 'Roadmap', 'Break the project into a few clear milestones.', 'Milestone', 'Due date',
    'Remove milestone', 'Add a milestone', 'New milestone', 'Milestone due date', 'Add', 'Untitled milestone',
    'Overdue', 'Today', 'Upcoming', 'No due date', 'Artifacts',
    'Attach documents, sheets, slides, boards or files from this workspace.', 'Remove artifact', 'Attach from Files',
    'Links', 'Keep source links and references beside the project.', 'Label', 'Link label', 'Link URL', 'Remove link',
    'Working notes', 'Plan next steps, decisions and review notes…', 'Close', 'More actions', 'Print / PDF',
    'Open Build studio', 'project', 'File', 'Workspace item', 'Project unavailable', 'Mark milestone complete',
    'Mark milestone incomplete', 'Export failed.', 'Task created', 'Task could not be saved.', 'Tasks', 'Back to list',
    'Loading…', 'Enter a label and an http(s) link.', 'Could not save. Your changes remain in this tab.',
    'This project changed elsewhere. Reload before saving again.',
  ]) {
    if (newKeys.includes(key)) continue;
    assert.equal(copy.en(key), key);
    assert.notEqual(copy.hi(key), key, `${key} has Hindi copy`);
    assert.notEqual(copy.bn(key), key, `${key} has Bengali copy`);
  }
});

test('Projects uses only the persisted project contract and existing task hand-off fields', () => {
  const contract = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.contract.ts'), 'utf8');
  const authority = readFileSync(join(root, '../backend/upstream/backend/src/workspace-apps/workspace-apps.authority.ts'), 'utf8');
  const backendTest = readFileSync(join(root, '../backend/tests/contracts/workspace-apps/apps.test.mjs'), 'utf8');
  const client = read('src/services/workspaceAppsClient.js');
  const format = read('src/lib/projectFormat.js');
  const page = read('src/pages/dashboard/WorkspaceProjects.jsx');
  for (const token of [
    "if (app === 'projects')",
    "if (value.status !== undefined && !['active', 'paused', 'done'].includes(String(value.status)))",
    "if (value.summary !== undefined && (typeof value.summary !== 'string' || value.summary.length > 2000))",
    "if (value.notes !== undefined && (typeof value.notes !== 'string' || value.notes.length > 12000))",
    "if (value.milestones !== undefined && (!Array.isArray(value.milestones) || value.milestones.length > 100))",
    'validDateOnly(milestone.due)',
    'safeHttpUrl(link.url, false)',
    "const projectArtifactKinds = ['file', ...nativeKinds];",
    "if (value.updates !== undefined && (!Array.isArray(value.updates) || value.updates.length > 200))",
    "['on-track', 'at-risk', 'off-track'].includes(String(update.health))",
    "if (app === 'projects') return { title: name, summary: '', status: 'active', milestones: [], links: [], artifacts: [], updates: [], artifactIds: [], notes: '' };",
  ]) {
    assert.ok(contract.includes(token), `backend contract validates ${token}`);
  }
  assert.match(backendTest, /projects validate status, milestones, links, artifacts, health updates and notes/);
  assert.match(contract, /projectLinkIds\.has\(link\.id\)/);
  assert.match(contract, /projectMilestoneIds\.has\(milestone\.id\)/);
  assert.match(contract, /projectArtifactIds\.has\(artifact\.id\)/);
  assert.match(contract, /projectUpdateIds\.has\(update\.id\)/);
  assert.match(contract, /projectArtifactKinds\.includes\(String\(artifact\.kind\)\)/);
  for (const field of ['listItemId', 'title', 'notes', 'dueAt', 'priority', 'starred', 'labels', 'assignedEmail', 'parentId', 'recurrence']) {
    assert.ok(format.includes(field), `projectFormat emits task field ${field}`);
    assert.ok(client.includes(field), `createTask client accepts task field ${field}`);
  }
  assert.ok(page.includes('client.taskLists(signal)'));
  assert.ok(page.includes('client.createTask(fields)'));
  assert.ok(page.includes('client.taskLists(signal)'));
  assert.match(authority, /edit: canEdit, rename: canEdit, history: canEdit, comment: canEdit \|\| access\.role === 'commenter'/);
  assert.match(authority, /manage: canManage/);
  assert.match(authority, /commentLifecycle: true, commentReactions: true, commentAssignment: true/);
  assert.equal(format.includes('artifactIds'), false);
  assert.doesNotMatch(page, /projectTasks|linkedTasks|addProjectTask/);
});

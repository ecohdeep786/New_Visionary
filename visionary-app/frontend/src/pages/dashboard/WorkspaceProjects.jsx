import { useEffect, useMemo, useRef, useState } from 'react';
import { editedFileName, flushWrites } from '@/lib/editorWrites';
import { taskDestination, taskOrigin } from '@/lib/taskOrigin';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays, CheckCircle2, Circle, ClipboardCopy, Clock, Copy, Download, ExternalLink, FolderKanban, Link as LinkIcon,
  List, ListPlus, Map as MapIcon, MoreHorizontal, Pencil, Plus, Printer, Search, Trash2, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { validSketch } from '@/lib/buildSketch';
import { validProjectFiles } from '@/lib/agentFiles';
import { builderCopy } from '@/lib/studentBuildCopy';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import ProductAction from '@/components/ui/ProductAction';
import { SearchField, StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  CommentsPanel, EditorHeader, FilesPickerDialog, ResourceShareDialog, RowTime, downloadBlob, formatWhen, useNativeItem, VersionHistoryPanel,
} from '@/components/dashboard/WorkspaceAppsShared';
import {
  MILESTONE_TIMING_LABELS, PROJECT_HEALTH, PROJECT_HEALTH_LABELS, PROJECT_SORTS, PROJECT_STATUS_LABELS, isValidMilestoneDue,
  isValidProjectLinkUrl, latestProjectHealth, localDateKey, milestoneTaskFields, milestoneTiming, nextOpenMilestone,
  normalizeProjectContent, overdueMilestoneCount, projectCardSummary, projectFilename, projectMarkdown, projectMatchesQuery,
  projectProgress, projectStatusCounts, projectSummaryText, sortProjectCards, sortedProjectUpdates, sortedRoadmapMilestones,
} from '@/lib/projectFormat';
import '@/styles/workspace-apps.css';
import '@/styles/projects-visionary-material3.css';

const ARTIFACT_ROUTES = {
  file: '/dashboard/files', document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets',
  slide: '/dashboard/slides', form: '/dashboard/forms', canvas: '/dashboard/canvas', project: '/dashboard/projects',
};
const HEALTH_LABEL = PROJECT_HEALTH_LABELS;
const TIMING_LABEL = MILESTONE_TIMING_LABELS;
const PROJECT_FILTERS = ['all', 'active', 'paused', 'done'];

function blankProject(name) {
  return { title: name, summary: '', status: 'active', milestones: [], links: [], artifacts: [], updates: [], notes: '' };
}
function learningProject(name) {
  return { ...blankProject(name), summary: 'Plan, build and review a project grounded in what I am learning.', milestones: [
    { id: crypto.randomUUID(), title: 'Choose a question and gather sources', due: '', done: false },
    { id: crypto.randomUUID(), title: 'Create the first artifact', due: '', done: false },
    { id: crypto.randomUUID(), title: 'Review feedback and submit a revision', due: '', done: false },
  ] };
}
function projectCopySets(t) {
  return {
    labels: {
      project: t('project'), summary: t('Summary'), status: t('Status'), progress: t('Milestones complete'), health: t('Health'),
      milestones: t('Milestones'), updates: t('Project updates'), links: t('Links'), artifacts: t('Artifacts'),
      notes: t('Working notes'), file: t('File'), workspaceItem: t('Workspace item'), nextMilestone: t('Next milestone'),
      untitledMilestone: t('Untitled milestone'),
    },
    statusValues: { active: t('Active'), paused: t('Paused'), done: t('Done') },
    healthValues: { 'on-track': t('On track'), 'at-risk': t('At risk'), 'off-track': t('Off track') },
    timingValues: { done: t('Done'), overdue: t('Overdue'), today: t('Today'), upcoming: t('Upcoming'), none: t('No due date') },
  };
}

export default function WorkspaceProjects() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params] = useSearchParams(); const itemId = params.get('item');
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const queryRoot = useMemo(() => ['account', account?.id, 'workspace-apps', ctx?.workspaceId], [account?.id, ctx?.workspaceId]);
  if (!itemId) return <ProjectsLibrary locale={locale} t={t} client={client} queryRoot={queryRoot} />;
  return <ProjectEditor key={JSON.stringify([...queryRoot, itemId])} itemId={itemId} ctx={ctx} account={account} locale={locale} t={t} client={client} queryRoot={queryRoot} />;
}

function ProjectsLibrary({ locale, t, client, queryRoot }) {
  const navigate = useNavigate(); const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState('updated');
  const [dialogOpen, setDialogOpen] = useState(false); const [name, setName] = useState(''); const [templateId, setTemplateId] = useState('blank');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const listKey = useMemo(() => [...queryRoot, 'apps', 'projects', 'list'], [queryRoot]);
  const listQuery = useQuery({
    queryKey: listKey, retry: false,
    queryFn: ({ signal }) => client.appList('projects', {}, signal),
  });
  const items = useMemo(() => listQuery.data?.items || [], [listQuery.data]);
  const detailQueries = useQueries({
    queries: items.map(item => ({
      queryKey: [...queryRoot, 'apps', 'item', item.id],
      queryFn: ({ signal }) => client.detail(item.id, signal),
      retry: false,
      staleTime: 30_000,
    })),
  });
  const templates = useMemo(() => [
    { id: 'blank', label: t('Blank'), description: t('Start with a blank {app}', { app: t('project') }), content: null },
    { id: 'learning', label: t('Learning project'), description: t('Question, first artifact, review and revision'), content: learningProject },
  ], [t]);
  const todayKey = localDateKey();
  const cards = items.map((item, index) => {
    const state = detailQueries[index];
    const result = state?.data;
    const detail = result?.item?.id === item.id ? result : (state?.isError ? { item, content: null, detailError: true } : null);
    return projectCardSummary(item, detail, todayKey);
  });
  const counts = projectStatusCounts(cards);
  const queryText = search.trim();
  const visible = sortProjectCards(cards.filter(card => {
    if (statusFilter !== 'all' && card.status !== statusFilter) return false;
    return projectMatchesQuery(card.content, queryText);
  }), sort, locale);

  function openCreate() {
    setName(`${t('Untitled')} ${t('project')}`); setTemplateId('blank'); setError(''); setDialogOpen(true);
  }
  async function create(event) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const template = templates.find(row => row.id === templateId) || templates[0];
      const content = typeof template.content === 'function' ? template.content(name.trim()) : template.content;
      const created = await client.appCreate('projects', name.trim(), content ?? null);
      queryClient.setQueryData([...queryRoot, 'apps', 'item', created.item.id], created);
      void queryClient.invalidateQueries({ queryKey: listKey });
      setDialogOpen(false);
      navigate('?item=' + encodeURIComponent(created.item.id));
    } catch (cause) { setError(cause?.message || t('Could not create item. Try again.')); }
    finally { setBusy(false); }
  }
  async function duplicateCard(card) {
    if (!card.editable || busyId) return;
    setBusyId(card.id); setNotice('');
    try {
      const key = [...queryRoot, 'apps', 'item', card.id];
      const cached = queryClient.getQueryData(key);
      const detail = cached?.item?.id === card.id && Number.isFinite(cached.revision) ? cached : await client.detail(card.id);
      if (detail?.capabilities?.edit === false) return;
      const content = normalizeProjectContent(detail.content, detail.item?.name || card.name);
      const title = (t('Copy of {title}', { title: content.title || card.name || t('Untitled') }) || card.name).slice(0, 180);
      const result = await client.appCreate('projects', title, { ...content, title });
      queryClient.setQueryData([...queryRoot, 'apps', 'item', result.item.id], result);
      void queryClient.invalidateQueries({ queryKey: listKey });
      navigate('?item=' + encodeURIComponent(result.item.id));
    } catch { setNotice(t('Could not duplicate project.')); }
    finally { setBusyId(''); }
  }

  return <div className="v-page v-apps-page v-apps-library v-projects-page v-projects-library" lang={locale}>
    <header className="apps-library-header projects-library-header">
      <div className="apps-library-title">
        <div><h1>{t('Projects')}</h1></div>
      </div>
      <div className="apps-library-actions">
        <SearchField label={t('Search {app}', { app: t('Projects') })} value={search}
          onValueChange={setSearch} clearLabel={t('Clear search')} />
        {items.length > 0 && <select className="v-field projects-sort-select" aria-label={t('Sort by')} value={sort} onChange={event => setSort(event.target.value)}>
          {PROJECT_SORTS.map(option => <option key={option.id} value={option.id}>{t(option.label)}</option>)}
        </select>}
        <ProductAction variant="primary" onClick={openCreate}><Plus size={17} aria-hidden="true" />{t('New')}</ProductAction>
      </div>
    </header>
    {items.length > 0 && <div className="projects-library-toolbar">
      <div className="projects-filter-bar" role="group" aria-label={t('Status')}>
        {PROJECT_FILTERS.map(id => <button key={id} type="button" className="projects-filter-chip" aria-pressed={statusFilter === id} onClick={() => setStatusFilter(id)}>
          {t(id === 'all' ? 'All' : PROJECT_STATUS_LABELS[id])}
          <span className="projects-filter-count">{id === 'all' ? counts.all : counts[id]}</span>
        </button>)}
      </div>
    </div>}
    {notice && <div className="apps-notice projects-library-notice" data-tone="error" role="alert">
      <span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button>
    </div>}
    {listQuery.isPending && <WorkspaceSkeleton label={t('Loading…')} />}
    {listQuery.isError && <StateMessage tone="error" title={t('Could not load items.')}>
      <ProductAction onClick={() => listQuery.refetch()}>{t('Try again')}</ProductAction>
    </StateMessage>}
    {!listQuery.isPending && !listQuery.isError && items.length === 0 && <StateMessage
      illustration="projects" title={t('No projects yet')} detail={t('Create your first {app} to get started.', { app: t('project') })} />}
    {!listQuery.isPending && !listQuery.isError && items.length > 0 && visible.length === 0 && <StateMessage
      icon={Search} title={t('No matching projects')} detail={t('Try a different search or clear filters.')} />}
    {!listQuery.isPending && !listQuery.isError && visible.length > 0 && <ul className="projects-card-grid" aria-label={t('Projects')}>
      {visible.map(card => <li key={card.id}>
        <article className="project-card" data-status={card.status} data-health={card.health} data-shared={card.shared || undefined} data-busy={busyId === card.id || undefined}>
          <div className="project-card-head">
            <span className="project-card-mark" aria-hidden="true"><FolderKanban size={18} strokeWidth={1.8} /></span>
            <div className="project-card-title">
              <button type="button" className="project-card-open" onClick={() => navigate('?item=' + encodeURIComponent(card.id))}>
                <span dir="auto">{card.name || t('Untitled')}</span>
              </button>
              <span className="project-card-updated"><RowTime value={card.updatedAt} locale={locale} describe={when => t('Edited {when}', { when })} /></span>
            </div>
            {!card.detailError && <span className="project-status-pill" data-status={card.status}>{t(PROJECT_STATUS_LABELS[card.status])}</span>}
          </div>
          {card.summary && <p className="project-card-summary">{card.summary}</p>}
          {card.detailError ? <p className="apps-muted">{t('Project unavailable')}</p>
            : !card.detailLoaded ? <div className="project-card-loading" role="status">
              <span className="sr-only">{t('Loading…')}</span><span aria-hidden="true" />
            </div> : <>
            {card.progress.total > 0 && <div className="project-card-progress">
              <div role="progressbar" aria-label={t('Milestones complete')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={card.progress.percent}>
                <span style={{ inlineSize: `${card.progress.percent}%` }} />
              </div>
              <span>{t(card.progress.total === 1 ? '{done} of 1 milestone complete' : '{done} of {total} milestones complete', { done: card.progress.done, total: card.progress.total })}</span>
            </div>}
            {card.progress.total > 0 && <div className="project-card-meta">
              <span className="project-health-chip" data-health={card.health}>{t(HEALTH_LABEL[card.health] || 'On track')}</span>
              {card.overdue > 0 && <span className="project-overdue-chip"><Clock size={13} aria-hidden="true" />{t('Overdue')} · {card.overdue}</span>}
            </div>}
            {card.nextMilestone && <p className="project-card-next">
              <CalendarDays size={15} aria-hidden="true" />
              <span className="project-card-next-copy"><span className="project-card-next-label">{t('Next milestone')}</span><span dir="auto">{card.nextMilestone.title || t('Untitled milestone')}</span></span>
              <span className="project-timing-pill" data-state={card.nextTiming}>{card.nextMilestone.due ? `${card.nextMilestone.due} · ` : ''}{t(TIMING_LABEL[card.nextTiming])}</span>
            </p>}
            {(card.counts.artifacts > 0 || card.counts.updates > 0 || card.shared || card.editable) && <footer className="project-card-foot">
              {(card.counts.artifacts > 0 || card.counts.updates > 0) && <span className="project-card-counts">
                {[
                  card.counts.artifacts > 0 && `${t('Artifacts')} ${card.counts.artifacts.toLocaleString(locale)}`,
                  card.counts.updates > 0 && `${t('Project updates')} ${card.counts.updates.toLocaleString(locale)}`,
                ].filter(Boolean).join(' · ')}
              </span>}
              <span className="project-card-foot-actions">
                {card.shared && <span className="project-shared-tag">{t('Shared')}</span>}
                {card.editable && <button type="button" className="apps-icon-btn project-card-copy" disabled={busyId === card.id}
                  onClick={() => void duplicateCard(card)} aria-label={t('Make a copy')} title={t('Make a copy')}><Copy size={16} aria-hidden="true" /></button>}
              </span>
            </footer>}
          </>}
        </article>
      </li>)}
    </ul>}
    <Dialog open={dialogOpen} onOpenChange={open => { if (!busy) setDialogOpen(open); }}>
      <DialogContent className="files-dialog apps-new-dialog projects-create-dialog" lang={locale}>
        <DialogHeader><DialogTitle>{t('New project')}</DialogTitle><DialogDescription>{t('Name it and choose a starting point.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={create}>
          <label htmlFor="apps-new-name">{t('Name')}</label>
          <input id="apps-new-name" autoFocus readOnly={busy} className="v-field" maxLength={180} value={name} onChange={event => setName(event.target.value)} required />
          <div className="apps-template-list" role="radiogroup" aria-label={t('Template')}>
            {templates.map(template => <label key={template.id} className="apps-template-option" data-selected={templateId === template.id || undefined}>
              <input type="radio" name="apps-template" disabled={busy} value={template.id} checked={templateId === template.id} onChange={() => setTemplateId(template.id)} />
              <span><strong>{template.label}</strong>{template.description && <em>{template.description}</em>}</span>
            </label>)}
          </div>
          {error && <p className="files-dialog-error" role="alert">{error}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" disabled={busy} onClick={() => setDialogOpen(false)}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" busy={busy} disabled={!name.trim()}>
              <span className="apps-submit-label" aria-live="polite">
                <span aria-hidden={busy}>{t('Create')}</span>
                <span aria-hidden={!busy}>{t('Creating…')}</span>
              </span>
            </ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

function ProjectEditor({ itemId, ctx, account, locale, t, client, queryRoot }) {
  const navigate = useNavigate(); const [, setParams] = useSearchParams();
  const { query, queryClient } = useNativeItem(client, queryRoot, itemId);
  const [content, setContent] = useState(null); const contentRef = useRef(null); const revisionRef = useRef(1);
  const [lastSaved, setLastSaved] = useState(''); const [saveState, setSaveState] = useState('saved');
  const [message, setMessage] = useState(''); const [messageTone, setMessageTone] = useState('info');
  const [panel, setPanel] = useState(null); const [shareOpen, setShareOpen] = useState(false); const [pickerOpen, setPickerOpen] = useState(false);
  const [milestoneTitle, setMilestoneTitle] = useState(''); const [milestoneDue, setMilestoneDue] = useState('');
  const [linkLabel, setLinkLabel] = useState(''); const [linkUrl, setLinkUrl] = useState('');
  const [updateText, setUpdateText] = useState(''); const [updateHealth, setUpdateHealth] = useState('on-track'); const [milestoneView, setMilestoneView] = useState('list');
  const [editingUpdateId, setEditingUpdateId] = useState(null); const [editUpdateText, setEditUpdateText] = useState(''); const [editUpdateHealth, setEditUpdateHealth] = useState('on-track');
  const [taskDialog, setTaskDialog] = useState(null); const [taskListId, setTaskListId] = useState(''); const [taskBusy, setTaskBusy] = useState(false); const [taskError, setTaskError] = useState('');
  const [duplicating, setDuplicating] = useState(false);
  const loaded = useRef(false); const saving = useRef(null);
  const committed = useRef('');
  const savedFile = useRef(null);
  const [taskLink, setTaskLink] = useState('');
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const capabilities = query.data?.capabilities || {};
  const editable = query.data?.capabilities?.edit !== false;
  const canComment = capabilities.comment === true;
  const canHistory = capabilities.history === true;
  const canDuplicate = editable && capabilities.manage === true;
  const taskListsQuery = useQuery({
    queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'lists'],
    enabled: Boolean(editable && query.isSuccess), retry: false, staleTime: 60_000,
    queryFn: ({ signal }) => client.taskLists(signal),
  });
  const writableTaskLists = (taskListsQuery.data?.lists || []).filter(list => list && list.id && ['owner', 'editor'].includes(list.capability));
  const canCreateTasks = Boolean(editable && taskListsQuery.isSuccess && writableTaskLists.length > 0);
  useEffect(() => {
    if (!query.data || loaded.current) return;
    loaded.current = true; const next = { ...blankProject(query.data.item.name), ...query.data.content };
    contentRef.current = next; setContent(next); revisionRef.current = query.data.revision; savedFile.current = { name: query.data.item.name, title: next.title };
    committed.current = JSON.stringify(next); setLastSaved(committed.current); setSaveState('saved');
  }, [query.data]);
  function saveNow() {
    return flushWrites(saving, () => editable && contentRef.current && JSON.stringify(contentRef.current) !== committed.current, commit);
  }
  async function leaveEditor(go) {
    if (await saveNow() && mounted.current) go();
  }
  async function commit() {
    const next = contentRef.current;
    const json = JSON.stringify(next);
    setSaveState('saving');
    try {
      const rename = editedFileName(query.data?.capabilities, savedFile.current, next.title);
      const result = rename
        ? await client.save(itemId, next, revisionRef.current, undefined, savedFile.current.name)
        : await client.save(itemId, next, revisionRef.current);
      savedFile.current = { name: result.item.name, title: next.title };
      revisionRef.current = result.revision; committed.current = json; setLastSaved(json);
      setSaveState(JSON.stringify(contentRef.current) === json ? 'saved' : 'saving'); queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
      void queryClient.invalidateQueries({ queryKey: [...queryRoot, 'apps', 'projects', 'list'] }); return result; }
    catch (cause) { setSaveState('error'); setMessageTone('error'); setMessage(cause?.code === 'revision_conflict' ? t('This project changed elsewhere. Reload before saving again.') : t('Could not save. Your changes remain in this tab.')); return null; }

  }
  useEffect(() => {
    if (!loaded.current || !content) return undefined;
    if (JSON.stringify(content) === lastSaved) { if (!saving.current) setSaveState('saved'); return undefined; }
    setSaveState('saving'); const timer = setTimeout(() => { void saveNow(); }, 850); return () => clearTimeout(timer);
  }, [content, lastSaved]);
  function update(patch) { const next = { ...contentRef.current, ...patch }; contentRef.current = next; setContent(next); if (JSON.stringify(next) !== lastSaved) setSaveState('saving'); }
  function notify(text, tone = 'info') { setMessageTone(tone); setMessage(text); }
  function addMilestone(event) {
    event.preventDefault(); if (!milestoneTitle.trim()) return;
    const due = isValidMilestoneDue(milestoneDue) ? milestoneDue : '';
    update({ milestones: [...(contentRef.current.milestones || []), { id: crypto.randomUUID(), title: milestoneTitle.trim(), due, done: false }] });
    setMilestoneTitle(''); setMilestoneDue('');
  }
  function toggleMilestone(id) { update({ milestones: (contentRef.current.milestones || []).map(row => row.id === id ? { ...row, done: !row.done } : row) }); }
  function updateMilestone(id, patch) { update({ milestones: (contentRef.current.milestones || []).map(row => row.id === id ? { ...row, ...patch } : row) }); }
  function removeMilestone(id) { update({ milestones: (contentRef.current.milestones || []).filter(row => row.id !== id) }); }
  function addLink(event) {
    event.preventDefault(); if (!linkLabel.trim() || !isValidProjectLinkUrl(linkUrl)) { notify(t('Enter a label and an http(s) link.'), 'error'); return; }
    update({ links: [...(contentRef.current.links || []), { id: crypto.randomUUID(), label: linkLabel.trim(), url: linkUrl.trim() }] }); setLinkLabel(''); setLinkUrl(''); setMessage('');
  }
  function removeLink(id) { update({ links: (contentRef.current.links || []).filter(row => row.id !== id) }); }
  function addArtifact(item) {
    if ((contentRef.current.artifacts || []).some(row => row.id === item.id)) return;
    update({ artifacts: [...(contentRef.current.artifacts || []), { id: item.id, name: item.name, kind: item.kind, mimeType: item.mimeType || null }] });
  }
  function removeArtifact(id) { update({ artifacts: (contentRef.current.artifacts || []).filter(row => row.id !== id) }); }
  function postUpdate(event) {
    event.preventDefault(); if (!updateText.trim()) return;
    const health = PROJECT_HEALTH.includes(updateHealth) ? updateHealth : 'on-track';
    update({ updates: [...(contentRef.current.updates || []), { id: crypto.randomUUID(), text: updateText.trim().slice(0, 2000), health, createdAt: new Date().toISOString() }] });
    setUpdateText('');
  }
  function beginEditUpdate(updateRow) {
    setEditingUpdateId(updateRow.id); setEditUpdateText(updateRow.text || ''); setEditUpdateHealth(PROJECT_HEALTH.includes(updateRow.health) ? updateRow.health : 'on-track');
    setMessage('');
  }
  function cancelEditUpdate() { setEditingUpdateId(null); setEditUpdateText(''); setEditUpdateHealth('on-track'); }
  function saveUpdateEdit(event, id) {
    event.preventDefault();
    const text = editUpdateText.trim().slice(0, 2000); if (!text) return;
    const health = PROJECT_HEALTH.includes(editUpdateHealth) ? editUpdateHealth : 'on-track';
    update({ updates: (contentRef.current.updates || []).map(row => row.id === id ? { ...row, text, health } : row) });
    cancelEditUpdate();
  }
  function removeUpdate(id) {
    if (editingUpdateId === id) cancelEditUpdate();
    update({ updates: (contentRef.current.updates || []).filter(row => row.id !== id) });
  }
  function openArtifact(artifact) { const route = ARTIFACT_ROUTES[artifact.kind]; if (route) void leaveEditor(() => navigate(route + '?view=my&item=' + encodeURIComponent(artifact.id))); }
  function openTaskDialog(row) {
    if (!canCreateTasks) return;
    setTaskDialog(row); setTaskListId(writableTaskLists[0]?.id || ''); setTaskError('');
  }
  async function createTaskFromMilestone(event) {
    event.preventDefault();
    if (!taskDialog || taskBusy || !taskListId) return;
    const fields = milestoneTaskFields(taskDialog, contentRef.current?.title || query.data?.item?.name || '', taskListId);
    if (!fields) return;
    setTaskBusy(true); setTaskError('');
    try {
      if (!await saveNow()) { setTaskError(t('Could not save. Your changes remain in this tab.')); return; }
      fields.notes = [fields.notes, taskOrigin({ projectId: itemId })].filter(Boolean).join('\n');
      const created = await client.createTask(fields);
      setTaskLink(taskDestination(created, taskListId));
      setTaskDialog(null); setTaskListId(''); notify(t('Task created'), 'info');
      void queryClient.invalidateQueries({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'tasks'] });
    } catch (cause) { setTaskError(cause?.message || t('Task could not be saved.')); }
    finally { setTaskBusy(false); }
  }
  async function duplicateProject() {
    if (!canDuplicate || duplicating) return;
    setDuplicating(true); setMessage('');
    try {
      if (!await saveNow()) return;
      const current = contentRef.current;
      const fallback = query.data?.item?.name || t('Untitled');
      const title = (t('Copy of {title}', { title: current?.title || fallback }) || fallback).slice(0, 180) || fallback;
      const next = normalizeProjectContent({ ...current, title }, title);
      const result = await client.appCreate('projects', title, { ...next, title });
      queryClient.setQueryData([...queryRoot, 'apps', 'item', result.item.id], result);
      setParams({ item: result.item.id });
    } catch { notify(t('Could not duplicate project.'), 'error'); }
    finally { setDuplicating(false); }
  }
  function downloadMarkdown() {
    try {
      const current = contentRef.current;
      const title = current?.title || query.data?.item?.name || t('Untitled');
      const markdown = projectMarkdown({ ...current, title }, {
        ...projectCopySets(t), fallbackTitle: title, todayKey: localDateKey(), formatDate: value => formatWhen(value, locale),
      });
      downloadBlob(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), projectFilename(title));
    } catch { notify(t('Export failed.'), 'error'); }
  }
  async function copySummary() {
    const current = contentRef.current;
    const title = current?.title || query.data?.item?.name || t('Untitled');
    const project = normalizeProjectContent({ ...current, title }, title);
    const progress = projectProgress(project.milestones);
    const progressText = t(progress.total === 1 ? '{done} of 1 milestone complete' : '{done} of {total} milestones complete', { done: progress.done, total: progress.total });
    const text = projectSummaryText(project, {
      ...projectCopySets(t), fallbackTitle: title, todayKey: localDateKey(), progressText,
    });
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable.');
      await navigator.clipboard.writeText(text);
      notify(t('Copied to clipboard.'), 'info');
    } catch { notify(t('Could not copy to clipboard.'), 'error'); }
  }
  async function restored(result) {
    loaded.current = false; const next = { ...blankProject(result.item.name), ...result.content }; contentRef.current = next; setContent(next);
    revisionRef.current = result.revision; savedFile.current = { name: result.item.name, title: next.title }; committed.current = JSON.stringify(next); setLastSaved(committed.current); setSaveState('saved'); setPanel(null); queryClient.setQueryData([...queryRoot, 'apps', 'item', itemId], result);
  }
  if (query.isPending) return <div className="v-page v-apps-page" lang={locale}><WorkspaceSkeleton label={t('Loading…')} variant="editor" /></div>;
  if (query.isError || !content) return <div className="v-page v-apps-page apps-center-state" lang={locale} role="alert"><h1>{t('Project unavailable')}</h1><ProductAction onClick={() => setParams({})}>{t('Back to list')}</ProductAction></div>;
  const milestones = Array.isArray(content.milestones) ? content.milestones : [];
  const links = Array.isArray(content.links) ? content.links : [];
  const artifacts = Array.isArray(content.artifacts) ? content.artifacts : [];
  const progress = projectProgress(milestones);
  const updates = sortedProjectUpdates(content.updates);
  const health = latestProjectHealth(content.updates);
  const roadmap = sortedRoadmapMilestones(milestones);
  const todayKey = localDateKey();
  const nextMilestone = nextOpenMilestone(milestones);
  const nextTiming = nextMilestone ? milestoneTiming(nextMilestone, todayKey) : 'none';
  const overdueCount = overdueMilestoneCount(milestones, todayKey);
  const panelOpen = (panel === 'comments' && canComment) || (panel === 'history' && canHistory);
  return <div className="v-page v-apps-page v-apps-editor-page v-projects-page" lang={locale}>
    <EditorHeader capabilities={query.data.capabilities} item={{ ...query.data.item, name: content.title || query.data.item.name }} t={t}
      onBack={() => void leaveEditor(() => setParams({}))} onShare={capabilities.share === true ? () => setShareOpen(true) : undefined}
      onHistory={canHistory ? () => setPanel(panel === 'history' ? null : 'history') : undefined}
      onComments={canComment ? () => setPanel(panel === 'comments' ? null : 'comments') : undefined} saveState={saveState}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="apps-icon-btn project-more-btn" aria-label={t('More actions')} title={t('More actions')}><MoreHorizontal size={18} aria-hidden="true" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="files-action-menu project-actions-menu">
          {canDuplicate && <DropdownMenuItem disabled={duplicating} onSelect={() => void duplicateProject()}><Copy size={15} aria-hidden="true" />{t('Make a copy')}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => void leaveEditor(() => navigate('/dashboard/build'))}><ExternalLink size={15} aria-hidden="true" />{t('Open Build studio')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={downloadMarkdown}><Download size={15} aria-hidden="true" />{t('Download Markdown')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void copySummary()}><ClipboardCopy size={15} aria-hidden="true" />{t('Copy summary')}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => window.print()}><Printer size={15} aria-hidden="true" />{t('Print / PDF')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </EditorHeader>
    {ctx.role === 'student' && editable && validProjectFiles(content.buildFiles) && content.buildFiles['index.html']?.trim() &&
      <ProductAction className="justify-self-start" onClick={() => leaveEditor(() =>
        navigate('/dashboard/build?buildApp=' + encodeURIComponent(itemId)))}>{builderCopy(locale)('Open app in Build')}</ProductAction>}
    {ctx.role === 'student' && validSketch(content.build) &&
      <ProductAction className="justify-self-start" onClick={() => leaveEditor(() =>
        navigate('/dashboard/build?app=' + encodeURIComponent(itemId)))}>Open app in Build</ProductAction>}
    {message && <div className="apps-notice projects-notice" data-tone={messageTone} role="status"><span>{message}</span>
      {taskLink && message === t('Task created') && <ProductAction variant="quiet" onClick={() => void leaveEditor(() => navigate(taskLink))}>{t('Open in Tasks')}</ProductAction>}
      <button type="button" onClick={() => setMessage('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className={`projects-layout ${panelOpen ? 'has-panel' : ''}`}>
      <div className="projects-main">
        <section className="apps-card projects-header-card">
          <div className="projects-title-row">
            <div><label className="apps-field">{t('Project title')}<input className="projects-title-input" value={content.title || ''} disabled={!editable} maxLength={180} onChange={event => update({ title: event.target.value })} /></label>
              <label className="apps-field">{t('Summary')}<textarea className="v-field" rows={2} maxLength={2000} value={content.summary || ''} disabled={!editable} placeholder={t('What are you making or investigating?')} onChange={event => update({ summary: event.target.value })} /></label></div>
            <label className="apps-field projects-status">{t('Status')}<select className="v-field" data-status={content.status || 'active'} value={content.status || 'active'} disabled={!editable} onChange={event => update({ status: event.target.value })}><option value="active">{t('Active')}</option><option value="paused">{t('Paused')}</option><option value="done">{t('Done')}</option></select></label>
          </div>
          <div className="projects-progress"><div role="progressbar" aria-label={t('Milestones complete')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}><span style={{ inlineSize: `${progress.percent}%` }} /></div><span className="projects-progress-label">{t(progress.total === 1 ? '{done} of 1 milestone complete' : '{done} of {total} milestones complete', { done: progress.done, total: progress.total })}</span><span className="project-health-chip" data-health={health}>{t(HEALTH_LABEL[health])}</span></div>
          <div className="projects-hero-meta">
            {nextMilestone && <span className="projects-meta-item"><CalendarDays size={15} aria-hidden="true" /><span className="projects-meta-copy"><span>{t('Next milestone')}</span><strong dir="auto">{nextMilestone.title || t('Untitled milestone')}</strong></span><span className="project-timing-pill" data-state={nextTiming}>{nextMilestone.due ? `${nextMilestone.due} · ` : ''}{t(TIMING_LABEL[nextTiming])}</span></span>}
            {overdueCount > 0 && <span className="projects-meta-item projects-meta-overdue"><Clock size={15} aria-hidden="true" /><span>{t('Overdue')} · {overdueCount}</span></span>}
            {milestones.length === 0 && <span className="projects-meta-item projects-meta-muted">{t('Break the project into a few clear milestones.')}</span>}
          </div>
        </section>
        <section className="apps-card projects-section projects-updates" aria-label={t('Project updates')}>
          <header className="projects-updates-head"><h2>{t('Project updates')}</h2><span className="project-health-chip" data-health={health}>{t(HEALTH_LABEL[health])}</span></header>
          {editable && <form className="project-update-form" onSubmit={postUpdate}>
            <label className="apps-field projects-update-health">{t('Health')}<select className="v-field" value={updateHealth} onChange={event => setUpdateHealth(event.target.value)}><option value="on-track">{t('On track')}</option><option value="at-risk">{t('At risk')}</option><option value="off-track">{t('Off track')}</option></select></label>
            <label className="apps-field projects-update-text">{t('Share an update')}<textarea className="v-field" rows={2} maxLength={2000} value={updateText} onChange={event => setUpdateText(event.target.value)} placeholder={t('What changed since the last update?')} /></label>
            <ProductAction variant="primary" type="submit" disabled={!updateText.trim()}><Plus size={15} aria-hidden="true" />{t('Post update')}</ProductAction>
          </form>}
          {updates.length === 0 ? <p className="apps-muted">{t('No updates yet. Post progress, risks and decisions for this project.')}</p> : <ul className="project-update-list">{updates.map(updateRow => <li key={updateRow.id} className="project-update-item" data-health={updateRow.health}>
            {editingUpdateId === updateRow.id ? <form className="project-update-edit" onSubmit={event => saveUpdateEdit(event, updateRow.id)}>
              <div className="project-update-edit-fields">
                <label className="apps-field projects-update-health">{t('Health')}<select className="v-field" value={editUpdateHealth} onChange={event => setEditUpdateHealth(event.target.value)}><option value="on-track">{t('On track')}</option><option value="at-risk">{t('At risk')}</option><option value="off-track">{t('Off track')}</option></select></label>
                <label className="apps-field projects-update-text">{t('Share an update')}<textarea className="v-field" rows={2} maxLength={2000} value={editUpdateText} onChange={event => setEditUpdateText(event.target.value)} /></label>
              </div>
              <div className="project-update-edit-actions">
                <ProductAction variant="primary" type="submit" disabled={!editUpdateText.trim()}>{t('Save')}</ProductAction>
                <ProductAction variant="quiet" type="button" onClick={cancelEditUpdate}>{t('Cancel')}</ProductAction>
              </div>
            </form> : <>
              <div><header><span className="project-health-chip" data-health={updateRow.health}>{t(HEALTH_LABEL[updateRow.health] || 'On track')}</span><time dateTime={updateRow.createdAt}>{formatWhen(updateRow.createdAt, locale)}</time></header><p>{updateRow.text}</p></div>
              {editable && <div className="project-update-actions">
                <button type="button" className="apps-icon-btn" onClick={() => beginEditUpdate(updateRow)} aria-label={t('Edit update')} title={t('Edit update')}><Pencil size={14} aria-hidden="true" /></button>
                <button type="button" className="apps-icon-btn" onClick={() => removeUpdate(updateRow.id)} aria-label={t('Delete update')}><Trash2 size={14} aria-hidden="true" /></button>
              </div>}
            </>}
          </li>)}</ul>}
        </section>
        <div className="projects-grid">
          <section className="apps-card projects-section projects-milestones-section">
            <div className="projects-section-head"><h2>{t('Milestones')}</h2>
              <div className="projects-view-toggle" role="group" aria-label={t('Milestone view')}>
                <button type="button" aria-pressed={milestoneView === 'list'} onClick={() => setMilestoneView('list')}><List size={14} aria-hidden="true" />{t('List')}</button>
                <button type="button" aria-pressed={milestoneView === 'roadmap'} onClick={() => setMilestoneView('roadmap')}><MapIcon size={14} aria-hidden="true" />{t('Roadmap')}</button>
              </div>
            </div>
            {progress.total === 0 && <p className="apps-muted">{t('Break the project into a few clear milestones.')}</p>}
            {milestoneView === 'list' ? <ul className="project-milestones">{milestones.map(row => {
              const timing = milestoneTiming(row, todayKey);
              return <li key={row.id} data-done={row.done || undefined} data-state={timing} data-overdue={timing === 'overdue' || undefined}>
                <button type="button" className="tasks-check" disabled={!editable} onClick={() => toggleMilestone(row.id)} aria-label={t(row.done ? 'Mark milestone incomplete' : 'Mark milestone complete')}>{row.done ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}</button>
                <input value={row.title} disabled={!editable} aria-label={t('Milestone')} onChange={event => updateMilestone(row.id, { title: event.target.value })} />
                <div className="project-milestone-due">
                  <input type="date" className="v-field" value={row.due || ''} disabled={!editable} aria-label={t('Due date')} onChange={event => updateMilestone(row.id, { due: isValidMilestoneDue(event.target.value) ? event.target.value : '' })} />
                  <span className="project-timing-pill" data-state={timing}>{t(TIMING_LABEL[timing])}</span>
                </div>
                <div className="project-milestone-actions">
                  {canCreateTasks && <button type="button" className="apps-icon-btn project-task-btn" onClick={() => openTaskDialog(row)} aria-label={t('Add as task')} title={t('Add as task')}><ListPlus size={16} aria-hidden="true" /></button>}
                  {editable && <button type="button" className="apps-icon-btn" onClick={() => removeMilestone(row.id)} aria-label={t('Remove milestone')}><Trash2 size={15} aria-hidden="true" /></button>}
                </div>
              </li>;
            })}</ul> : <ol className="project-roadmap">{roadmap.map(row => {
              const timing = milestoneTiming(row, todayKey);
              return <li key={row.id} data-state={timing}>
                <button type="button" className="tasks-check" disabled={!editable} onClick={() => toggleMilestone(row.id)} aria-label={t(row.done ? 'Mark milestone incomplete' : 'Mark milestone complete')}>{row.done ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}</button>
                <div><strong>{row.title || t('Untitled milestone')}</strong><span>{row.due ? `${row.due} · ` : ''}{t(TIMING_LABEL[timing])}</span></div>
              </li>;
            })}</ol>}
            {editable && <form className="project-inline-form" onSubmit={addMilestone}>
              <input className="v-field" value={milestoneTitle} onChange={event => setMilestoneTitle(event.target.value)} placeholder={t('Add a milestone')} aria-label={t('New milestone')} maxLength={200} />
              <input type="date" className="v-field" value={milestoneDue} onChange={event => setMilestoneDue(event.target.value)} aria-label={t('Milestone due date')} />
              <ProductAction variant="secondary" type="submit" disabled={!milestoneTitle.trim()}><Plus size={15} aria-hidden="true" />{t('Add')}</ProductAction>
            </form>}
          </section>
          <section className="apps-card projects-section">
            <h2>{t('Artifacts')}</h2>
            {artifacts.length === 0 && <p className="apps-muted">{t('Attach documents, sheets, slides, boards or files from this workspace.')}</p>}
            <ul className="project-artifacts">{artifacts.map(artifact => <li key={artifact.id}>
              <button type="button" onClick={() => openArtifact(artifact)}><strong>{artifact.name}</strong><span>{t(artifact.kind === 'file' ? 'File' : 'Workspace item')}</span></button>
              {editable && <button type="button" className="apps-icon-btn" onClick={() => removeArtifact(artifact.id)} aria-label={t('Remove artifact')}><X size={15} aria-hidden="true" /></button>}
            </li>)}</ul>
            {editable && <ProductAction variant="secondary" onClick={() => setPickerOpen(true)}><Plus size={15} aria-hidden="true" />{t('Attach from Files')}</ProductAction>}
          </section>
          <section className="apps-card projects-section">
            <h2>{t('Links')}</h2>
            {links.length === 0 && <p className="apps-muted">{t('Keep source links and references beside the project.')}</p>}
            <ul className="project-links">{links.map(link => <li key={link.id}><a href={link.url} target="_blank" rel="noopener noreferrer"><LinkIcon size={14} aria-hidden="true" />{link.label}</a>{editable && <button type="button" className="apps-icon-btn" onClick={() => removeLink(link.id)} aria-label={t('Remove link')}><Trash2 size={14} aria-hidden="true" /></button>}</li>)}</ul>
            {editable && <form className="project-inline-form project-link-form" onSubmit={addLink}>
              <input className="v-field" value={linkLabel} onChange={event => setLinkLabel(event.target.value)} placeholder={t('Label')} aria-label={t('Link label')} maxLength={120} />
              <input className="v-field" type="url" value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://" aria-label={t('Link URL')} />
              <ProductAction variant="secondary" type="submit" disabled={!linkLabel.trim() || !linkUrl.trim()}><Plus size={15} aria-hidden="true" />{t('Add')}</ProductAction>
            </form>}
          </section>
          <section className="apps-card projects-section projects-notes">
            <h2>{t('Working notes')}</h2>
            <textarea className="v-field" rows={8} maxLength={12000} value={content.notes || ''} disabled={!editable} placeholder={t('Plan next steps, decisions and review notes…')} aria-label={t('Working notes')} onChange={event => update({ notes: event.target.value })} />
          </section>
        </div>
      </div>
      {panel === 'comments' && canComment && <CommentsPanel itemId={itemId} client={client} queryRoot={queryRoot} t={t} locale={locale} currentUid={account?.id}
        canComment={capabilities.comment === true} canEdit={capabilities.edit === true} commentLifecycle={capabilities.commentLifecycle === true}
        commentReactions={capabilities.commentReactions === true} commentAssignment={capabilities.commentAssignment === true}
        onClose={() => setPanel(null)} />}
      {panel === 'history' && canHistory && <VersionHistoryPanel canRestore={query.data.capabilities?.edit === true} itemId={itemId} client={client} onRestored={restored} t={t} locale={locale} onClose={() => setPanel(null)} />}
    </div>
    <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={query.data.item} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />
    <FilesPickerDialog locale={locale} open={pickerOpen} onOpenChange={setPickerOpen} onPick={addArtifact} t={t} workspaceId={ctx?.workspaceId} accountId={account?.id} title={t('Attach from Files')}
      filter={candidate => candidate.id !== itemId && !(content.artifacts || []).some(row => row.id === candidate.id)}
      kinds={['file', 'document', 'note', 'sheet', 'slide', 'form', 'canvas', 'project']} />
    <Dialog open={Boolean(taskDialog)} onOpenChange={open => { if (!open && !taskBusy) { setTaskDialog(null); setTaskError(''); } }}>
      <DialogContent className="files-dialog project-task-dialog" lang={locale}>
        <DialogHeader><DialogTitle>{t('Create task from milestone')}</DialogTitle><DialogDescription>{t('Turn this milestone into a task in Tasks.')}</DialogDescription></DialogHeader>
        <form className="files-dialog-form" onSubmit={createTaskFromMilestone}>
          <p className="project-task-milestone"><strong dir="auto">{taskDialog?.title || t('Untitled milestone')}</strong>{taskDialog?.due ? <span>{taskDialog.due}</span> : null}</p>
          <label htmlFor="project-task-list">{t('Task list')}</label>
          <select id="project-task-list" className="v-field" value={taskListId} disabled={taskBusy || writableTaskLists.length === 0} onChange={event => setTaskListId(event.target.value)}>
            {writableTaskLists.map(list => <option key={list.id} value={list.id}>{list.name || t('Tasks')}</option>)}
          </select>
          {taskError && <p className="files-dialog-error" role="alert">{taskError}</p>}
          <DialogFooter className="files-dialog-actions">
            <ProductAction variant="quiet" type="button" disabled={taskBusy} onClick={() => { setTaskDialog(null); setTaskError(''); }}>{t('Cancel')}</ProductAction>
            <ProductAction variant="primary" type="submit" busy={taskBusy} disabled={!taskDialog?.title?.trim() || !taskListId || writableTaskLists.length === 0}>{t('Create task')}</ProductAction>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </div>;
}

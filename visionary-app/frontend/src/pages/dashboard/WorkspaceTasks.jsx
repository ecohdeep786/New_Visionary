import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, LayoutGrid, List, ListTodo, Plus, Search, Share2, Star, Trash2, X } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import ProductAction from '@/components/ui/ProductAction';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { ResourceShareDialog, formatWhen } from '@/components/dashboard/WorkspaceAppsShared';
import { PRIORITY_LABELS, groupTasksByPriority, parseLabelsText, parseQuickTask, recurrenceLabelKey } from '@/lib/taskFormat';
import '@/styles/workspace-apps.css';

function toLocalDateValue(iso) { if (!iso) return ''; const d = new Date(iso); if (!Number.isFinite(d.getTime())) return ''; return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function toLocalTimeValue(iso) { if (!iso) return ''; const d = new Date(iso); if (!Number.isFinite(d.getTime())) return ''; return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
function fromLocal(date, time) { if (!date) return null; const value = new Date(`${date}T${time || '09:00'}:00`); return Number.isFinite(value.getTime()) ? value.toISOString() : null; }
const PRIORITY_LABEL = PRIORITY_LABELS;

export default function WorkspaceTasks() {
  const { ctx } = useWorkspace(); const { account } = useAuth(); const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params, setParams] = useSearchParams(); const queryClient = useQueryClient();
  const selectedListId = params.get('list'); const view = ['all', 'today', 'upcoming', 'assigned', 'completed', 'starred'].includes(params.get('view')) ? params.get('view') : 'all';
  const layout = params.get('layout') === 'board' ? 'board' : 'list';
  const deepTaskId = params.get('task');
  const [search, setSearch] = useState(''); const [selectedTaskId, setSelectedTaskId] = useState(deepTaskId);
  const [quickText, setQuickText] = useState('');
  const [draggingTaskId, setDraggingTaskId] = useState(null); const [dragOverPriority, setDragOverPriority] = useState(null);
  const [dialog, setDialog] = useState(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [shareOpen, setShareOpen] = useState(false);
  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const listsQuery = useQuery({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'lists'], enabled: Boolean(account?.id && ctx?.workspaceId), retry: false, queryFn: ({ signal }) => client.taskLists(signal) });
  const lists = listsQuery.data?.lists || [];
  const activeList = lists.find(list => list.id === selectedListId) || lists[0] || null;
  useEffect(() => { if (deepTaskId) setSelectedTaskId(deepTaskId); }, [deepTaskId]);
  useEffect(() => { if (!selectedListId && lists[0]) setParams({ list: lists[0].id, ...(view === 'all' ? {} : { view }), ...(layout === 'board' ? { layout: 'board' } : {}), ...(deepTaskId ? { task: deepTaskId } : {}) }, { replace: true }); }, [lists, selectedListId, deepTaskId]);
  const tasksQuery = useQuery({
    queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'tasks', activeList?.id, view, search],
    enabled: Boolean(account?.id && ctx?.workspaceId && activeList?.id), retry: false,
    queryFn: ({ signal }) => client.tasks({ listId: activeList.id, view, q: search }, signal),
  });
  const tasks = tasksQuery.data?.tasks || [];
  const topTasks = tasks.filter(task => !task.parentId);
  const selectedTask = tasks.find(task => task.id === selectedTaskId) || null;
  const refresh = async () => { await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'lists'] }),
    queryClient.invalidateQueries({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'tasks'] }),
  ]); };
  function setView(next) { setParams({ list: activeList?.id || '', ...(next === 'all' ? {} : { view: next }), ...(layout === 'board' ? { layout: 'board' } : {}) }); }
  function selectList(id) { setParams({ list: id, ...(view === 'all' ? {} : { view }), ...(layout === 'board' ? { layout: 'board' } : {}) }); setSelectedTaskId(null); }
  function setLayout(next) { const nextParams = new URLSearchParams(params); if (next === 'board') nextParams.set('layout', 'board'); else nextParams.delete('layout'); setParams(nextParams, { replace: true }); }
  function openNewTask(parent = null) {
    setError('');
    setDialog({ mode: 'task', task: null, parent, title: '', notes: '', date: toLocalDateValue(new Date().toISOString()), time: '', priority: 4, assignedEmail: '', recurrence: 'none', labelsText: '' });
  }
  function openEditTask(task) {
    setError('');
    setDialog({ mode: 'task', task, parent: null, title: task.title, notes: task.notes || '', date: toLocalDateValue(task.dueAt), time: toLocalTimeValue(task.dueAt), priority: task.priority || 4, assignedEmail: task.assignedEmail || '', recurrence: task.recurrence || 'none', labelsText: (task.labels || []).join(', ') });
  }
  async function submitTask(event) {
    event.preventDefault(); if (!dialog || busy) return;
    setBusy(true); setError('');
    try {
      const fields = { listItemId: activeList.id, title: dialog.title.trim(), notes: dialog.notes, dueAt: fromLocal(dialog.date, dialog.time), priority: Number(dialog.priority), starred: dialog.task ? Boolean(dialog.task.starred) : false, labels: parseLabelsText(dialog.labelsText), assignedEmail: dialog.assignedEmail.trim() || null, parentId: dialog.task?.parentId || dialog.parent?.id || null, recurrence: dialog.recurrence === 'none' ? null : dialog.recurrence };
      if (dialog.task) {
        const { listItemId: _list, parentId: _parent, ...patch } = fields;
        await client.updateTask(dialog.task.id, { ...patch, parentId: dialog.task.parentId || null });
      } else await client.createTask(fields);
      await refresh(); setDialog(null); setNotice(dialog.task ? t('Task updated') : t('Task created'));
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); } finally { setBusy(false); }
  }
  async function toggleComplete(task) {
    try {
      const result = await client.completeTask(task.id, !task.completedAt);
      await refresh(); if (result.nextTask) setNotice(t('Task completed. Next repeat created.'));
    } catch (cause) { setNotice(cause?.message || t('Task could not be updated.')); }
  }
  async function toggleStar(task) {
    if (!task.canEdit) return;
    try { await client.updateTask(task.id, { starred: !task.starred }); await refresh(); }
    catch (cause) { setNotice(cause?.message || t('Task could not be updated.')); }
  }
  async function quickAdd(event) {
    event.preventDefault(); if (!activeList || busy) return;
    const parsed = parseQuickTask(quickText, new Date()); if (!parsed) return;
    setBusy(true);
    try {
      await client.createTask({ listItemId: activeList.id, title: parsed.title, notes: '', dueAt: parsed.dueDate ? fromLocal(parsed.dueDate, '09:00') : null, priority: parsed.priority, starred: false, labels: parsed.labels, assignedEmail: null, parentId: null, recurrence: null });
      setQuickText(''); await refresh(); setNotice(t('Task created'));
    } catch (cause) { setNotice(cause?.message || t('Task could not be saved.')); } finally { setBusy(false); }
  }
  function startTaskDrag(event, task) {
    if (!task.canEdit) { event.preventDefault(); return; }
    setDraggingTaskId(task.id);
    try { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', task.id); } catch { /* drag data unavailable */ }
  }
  function endTaskDrag() { setDraggingTaskId(null); setDragOverPriority(null); }
  function priorityDragOver(event, priority) {
    if (!draggingTaskId) return;
    event.preventDefault();
    if (dragOverPriority !== priority) setDragOverPriority(priority);
  }
  async function dropTaskOnPriority(event, priority) {
    event.preventDefault();
    const id = draggingTaskId; setDraggingTaskId(null); setDragOverPriority(null);
    const task = tasks.find(row => row.id === id);
    if (!task || !task.canEdit || task.priority === priority) return;
    try { await client.updateTask(task.id, { priority }); await refresh(); setNotice(t('Priority updated')); }
    catch (cause) { setNotice(cause?.message || t('Task could not be updated.')); }
  }
  async function removeTask(task) {
    try { await client.deleteTask(task.id); setSelectedTaskId(null); await refresh(); setNotice(t('Task deleted')); }
    catch (cause) { setNotice(cause?.message || t('Task could not be deleted.')); }
  }
  async function createList(event) {
    event.preventDefault(); if (!dialog || busy || !dialog.title.trim()) return;
    setBusy(true); setError('');
    try { const created = await client.createTaskList(dialog.title.trim(), dialog.color || '#0071e3'); await refresh(); setDialog(null); setParams({ list: created.id }); }
    catch (cause) { setError(cause?.message || t('List could not be created.')); } finally { setBusy(false); }
  }
  const subtasksOf = task => tasks.filter(row => row.parentId === task.id);

  return <div className="v-page v-apps-page v-tasks-page" lang={locale}>
    <header className="apps-library-header">
      <div className="apps-library-title"><span className="apps-app-icon" aria-hidden="true"><ListTodo size={23} strokeWidth={1.75} /></span><div><h1>{t('Tasks')}</h1><p>{t('Plan personal and shared work, with due dates and repeats.')}</p></div></div>
      <div className="apps-library-actions"><ProductAction variant="primary" disabled={!activeList} onClick={() => openNewTask()}><Plus size={16} aria-hidden="true" />{t('New task')}</ProductAction></div>
    </header>
    {notice && <div className="apps-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label={t('Close')}><X size={15} aria-hidden="true" /></button></div>}
    <div className="tasks-layout">
      <aside className="tasks-rail" aria-label={t('Task lists')}>
        <div className="tasks-rail-head"><h2>{t('Lists')}</h2><button type="button" className="apps-icon-btn" onClick={() => { setError(''); setDialog({ mode: 'list', title: '', color: '#0071e3' }); }} aria-label={t('New list')}><Plus size={17} aria-hidden="true" /></button></div>
        {listsQuery.isPending && <p className="apps-muted" role="status">{t('Loading…')}</p>}
        {listsQuery.isError && <p className="files-dialog-error" role="alert">{t('Task lists could not be loaded.')}</p>}
        <nav className="tasks-list-nav">
          {lists.map(list => <button key={list.id} type="button" aria-current={activeList?.id === list.id ? 'true' : undefined} onClick={() => selectList(list.id)}>
            <span className="tasks-list-dot" data-color={list.color || '#0071e3'} aria-hidden="true" /><span>{list.name}</span>{list.shared && <em>{t('Shared')}</em>}<strong>{list.openCount}</strong>
          </button>)}
        </nav>
        {activeList && activeList.capability !== 'viewer' && <ProductAction variant="quiet" onClick={() => setShareOpen(true)}><Share2 size={15} aria-hidden="true" />{t('Share list')}</ProductAction>}
      </aside>
      <section className="tasks-main" aria-busy={tasksQuery.isPending || undefined}>
        <div className="tasks-toolbar">
          <div className="cal-views" role="group" aria-label={t('Task view')}>
            {[['all', 'All'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['assigned', 'Assigned to me'], ['starred', 'Starred'], ['completed', 'Completed']].map(([key, label]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{t(label)}</button>)}
          </div>
          <div className="tasks-layout-toggle" role="group" aria-label={t('Task layout')}>
            <button type="button" aria-pressed={layout === 'list'} onClick={() => setLayout('list')} aria-label={t('List')}><List size={15} aria-hidden="true" />{t('List')}</button>
            <button type="button" aria-pressed={layout === 'board'} onClick={() => setLayout('board')} aria-label={t('Board')}><LayoutGrid size={15} aria-hidden="true" />{t('Board')}</button>
          </div>
          <label className="apps-search compact"><Search size={16} aria-hidden="true" /><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Search tasks')} aria-label={t('Search tasks')} /></label>
        </div>
        <form className="tasks-quick-add" onSubmit={quickAdd}>
          <label className="sr-only" htmlFor="tasks-quick-input">{t('Quick add task')}</label>
          <input id="tasks-quick-input" className="v-field" value={quickText} disabled={!activeList || busy} onChange={event => setQuickText(event.target.value)} placeholder={t('Quick add: Lab report tomorrow !high #physics')} />
          <ProductAction variant="secondary" type="submit" disabled={!quickText.trim() || busy}><Plus size={15} aria-hidden="true" />{t('Add')}</ProductAction>
        </form>
        {tasksQuery.isPending && <div className="apps-library-state" role="status">{t('Loading…')}</div>}
        {tasksQuery.isError && <div className="apps-library-state" role="alert"><p>{tasksQuery.error?.message || t('Tasks could not be loaded.')}</p><ProductAction onClick={() => tasksQuery.refetch()}>{t('Try again')}</ProductAction></div>}
        {!tasksQuery.isPending && !tasksQuery.isError && topTasks.length === 0 && <div className="apps-library-empty compact"><span className="apps-empty-icon"><CheckCircle2 size={28} aria-hidden="true" /></span><h2>{view === 'completed' ? t('Nothing completed yet') : t('No tasks here')}</h2><p>{t('Add a task or switch views to see your work.')}</p>{view !== 'completed' && <ProductAction variant="primary" onClick={() => openNewTask()}><Plus size={16} aria-hidden="true" />{t('New task')}</ProductAction>}</div>}
        {!tasksQuery.isPending && !tasksQuery.isError && topTasks.length > 0 && layout === 'list' && <ul className="tasks-list">
          {topTasks.map(task => <li key={task.id} data-selected={selectedTaskId === task.id || undefined} data-completed={task.completedAt || undefined}>
            <button type="button" className="tasks-check" disabled={!task.canComplete} onClick={() => toggleComplete(task)} aria-label={t(task.completedAt ? 'Mark incomplete' : 'Mark complete')} aria-pressed={Boolean(task.completedAt)}>
              {task.completedAt ? <CheckCircle2 size={21} aria-hidden="true" /> : <Circle size={21} aria-hidden="true" />}
            </button>
            <button type="button" className="tasks-row-main" onClick={() => setSelectedTaskId(task.id)}>
              <strong dir="auto">{task.title}</strong>
              <span>
                {task.dueAt && <em data-overdue={!task.completedAt && new Date(task.dueAt) < new Date() || undefined}>{formatWhen(task.dueAt, locale)}</em>}
                {task.priority < 4 && <em data-priority={task.priority}>{t(PRIORITY_LABEL[task.priority])}</em>}
                {task.assignedEmail && <em>{task.assignedEmail}</em>}
                {(task.labels || []).map(label => <em key={label} className="tasks-label">#{label}</em>)}
                {task.recurrence && <em>{t(recurrenceLabelKey(task.recurrence))}</em>}
              </span>
            </button>
            <div className="tasks-row-side">
              <button type="button" className="tasks-star" aria-label={t(task.starred ? 'Remove star' : 'Star task')} aria-pressed={Boolean(task.starred)} disabled={!task.canEdit}
                onClick={event => { event.stopPropagation(); void toggleStar(task); }}>{task.starred ? <Star size={17} fill="currentColor" aria-hidden="true" /> : <Star size={17} aria-hidden="true" />}</button>
              {subtasksOf(task).length > 0 && <span>{subtasksOf(task).filter(sub => sub.completedAt).length}/{subtasksOf(task).length}</span>}
            </div>
            {subtasksOf(task).length > 0 && <ul className="tasks-subtasks">
              {subtasksOf(task).map(sub => <li key={sub.id} data-completed={sub.completedAt || undefined}>
                <button type="button" className="tasks-check small" disabled={!sub.canComplete} onClick={() => toggleComplete(sub)} aria-label={t(sub.completedAt ? 'Mark incomplete' : 'Mark complete')}>{sub.completedAt ? <CheckCircle2 size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}</button>
                <button type="button" onClick={() => setSelectedTaskId(sub.id)}>{sub.title}</button>
              </li>)}
            </ul>}
          </li>)}
        </ul>}
        {!tasksQuery.isPending && !tasksQuery.isError && topTasks.length > 0 && layout === 'board' && <div className="tasks-board" aria-label={t('Task board')}>
          {groupTasksByPriority(topTasks).map(column => <section key={column.priority} className="tasks-board-col" data-priority={column.priority} data-drag-over={dragOverPriority === column.priority || undefined}
            onDragOver={event => priorityDragOver(event, column.priority)} onDragLeave={() => { if (dragOverPriority === column.priority) setDragOverPriority(null); }} onDrop={event => void dropTaskOnPriority(event, column.priority)}>
            <header><h3>{t(column.label)}</h3><span>{column.tasks.length}</span></header>
            <div className="tasks-board-list">
              {column.tasks.map(task => <article key={task.id} className="tasks-board-card" draggable={Boolean(task.canEdit)} data-selected={selectedTaskId === task.id || undefined} data-completed={task.completedAt || undefined}
                onDragStart={event => startTaskDrag(event, task)} onDragEnd={endTaskDrag}>
                <div className="tasks-board-card-top">
                  <button type="button" className="tasks-check small" disabled={!task.canComplete} onClick={() => void toggleComplete(task)} aria-label={t(task.completedAt ? 'Mark incomplete' : 'Mark complete')} aria-pressed={Boolean(task.completedAt)}>
                    {task.completedAt ? <CheckCircle2 size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}
                  </button>
                  <button type="button" className="tasks-board-title" onClick={() => setSelectedTaskId(task.id)}><strong dir="auto">{task.title}</strong></button>
                  <button type="button" className="tasks-star" aria-label={t(task.starred ? 'Remove star' : 'Star task')} aria-pressed={Boolean(task.starred)} disabled={!task.canEdit}
                    onClick={() => void toggleStar(task)}>{task.starred ? <Star size={16} fill="currentColor" aria-hidden="true" /> : <Star size={16} aria-hidden="true" />}</button>
                </div>
                <div className="tasks-board-meta">
                  {task.dueAt && <em data-overdue={!task.completedAt && new Date(task.dueAt) < new Date() || undefined}>{formatWhen(task.dueAt, locale)}</em>}
                  {task.assignedEmail && <em>{task.assignedEmail}</em>}
                  {(task.labels || []).map(label => <em key={label} className="tasks-label">#{label}</em>)}
                </div>
              </article>)}
              {column.tasks.length === 0 && <p className="tasks-board-empty">{t('Drop tasks here')}</p>}
            </div>
          </section>)}
        </div>}
      </section>
      {selectedTask && <aside className="apps-side-panel tasks-inspector" aria-label={t('Task details')}>
        <header><h2>{t('Task details')}</h2><button type="button" className="apps-icon-btn" onClick={() => setSelectedTaskId(null)} aria-label={t('Close')}><X size={18} aria-hidden="true" /></button></header>
        <div className="apps-side-scroll">
          <h3>{selectedTask.title}</h3>
          <dl className="tasks-detail-list">
            <div><dt>{t('List')}</dt><dd>{activeList?.name}</dd></div>
            <div><dt>{t('Status')}</dt><dd>{selectedTask.completedAt ? t('Completed') : t('Open')}</dd></div>
            {selectedTask.dueAt && <div><dt>{t('Due')}</dt><dd>{formatWhen(selectedTask.dueAt, locale)}</dd></div>}
            <div><dt>{t('Priority')}</dt><dd>{t(PRIORITY_LABEL[selectedTask.priority])}</dd></div>
            {selectedTask.assignedEmail && <div><dt>{t('Assigned to')}</dt><dd>{selectedTask.assignedEmail}</dd></div>}
            {selectedTask.recurrence && <div><dt>{t('Repeat')}</dt><dd>{t(recurrenceLabelKey(selectedTask.recurrence))}</dd></div>}
            {(selectedTask.labels || []).length > 0 && <div><dt>{t('Labels')}</dt><dd>{(selectedTask.labels || []).map(label => `#${label}`).join(' ')}</dd></div>}
          </dl>
          {selectedTask.notes && <p className="tasks-notes">{selectedTask.notes}</p>}
          {selectedTask.canComplete && <div className="tasks-inspector-actions">
            <ProductAction variant="primary" onClick={() => toggleComplete(selectedTask)}>{selectedTask.completedAt ? t('Reopen task') : t('Mark complete')}</ProductAction>
            {selectedTask.canEdit && <ProductAction variant="secondary" onClick={() => openEditTask(selectedTask)}>{t('Edit task')}</ProductAction>}
            {selectedTask.canEdit && !selectedTask.parentId && <ProductAction variant="quiet" onClick={() => openNewTask(selectedTask)}><Plus size={15} aria-hidden="true" />{t('Add subtask')}</ProductAction>}
            {selectedTask.canEdit && <ProductAction variant="quiet" onClick={() => removeTask(selectedTask)}><Trash2 size={15} aria-hidden="true" />{t('Delete task')}</ProductAction>}
          </div>}
          {!selectedTask.parentId && subtasksOf(selectedTask).length > 0 && <section className="tasks-detail-subtasks"><h4>{t('Subtasks')}</h4><ul>{subtasksOf(selectedTask).map(sub => <li key={sub.id}><button type="button" className="tasks-check small" disabled={!sub.canComplete} onClick={() => toggleComplete(sub)} aria-label={t(sub.completedAt ? 'Mark incomplete' : 'Mark complete')}>{sub.completedAt ? <CheckCircle2 size={17} aria-hidden="true" /> : <Circle size={17} aria-hidden="true" />}</button><span data-completed={sub.completedAt || undefined}>{sub.title}</span></li>)}</ul></section>}
        </div>
      </aside>}
    </div>
    <Dialog open={Boolean(dialog)} onOpenChange={open => { if (!open && !busy) setDialog(null); }}>
      <DialogContent className="files-dialog tasks-dialog">
        {dialog?.mode === 'list' && <form className="files-dialog-form" onSubmit={createList}>
          <DialogHeader><DialogTitle>{t('New list')}</DialogTitle><DialogDescription>{t('Keep personal tasks or a shared list together.')}</DialogDescription></DialogHeader>
          <label htmlFor="tasks-list-name">{t('List name')}</label>
          <input id="tasks-list-name" autoFocus required maxLength={100} className="v-field" value={dialog.title} onChange={event => setDialog({ ...dialog, title: event.target.value })} />
          <label htmlFor="tasks-list-color">{t('Color')}</label><input id="tasks-list-color" type="color" value={dialog.color} onChange={event => setDialog({ ...dialog, color: event.target.value })} />
          {error && <p className="files-dialog-error" role="alert">{error}</p>}
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" disabled={busy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" busy={busy} disabled={!dialog.title.trim()}>{t('Create')}</ProductAction></DialogFooter>
        </form>}
        {dialog?.mode === 'task' && <form className="files-dialog-form" onSubmit={submitTask}>
          <DialogHeader><DialogTitle>{dialog.task ? t('Edit task') : dialog.parent ? t('New subtask') : t('New task')}</DialogTitle><DialogDescription>{dialog.parent ? t('Add a step inside “{task}”.', { task: dialog.parent.title }) : activeList?.name}</DialogDescription></DialogHeader>
          <label htmlFor="task-title">{t('Title')}</label><input id="task-title" autoFocus required maxLength={200} className="v-field" value={dialog.title} onChange={event => setDialog({ ...dialog, title: event.target.value })} />
          <label htmlFor="task-notes">{t('Notes')}</label><textarea id="task-notes" className="v-field" rows={3} maxLength={4000} value={dialog.notes} onChange={event => setDialog({ ...dialog, notes: event.target.value })} />
          <label htmlFor="task-labels">{t('Labels')}</label><input id="task-labels" className="v-field" maxLength={300} value={dialog.labelsText || ''} onChange={event => setDialog({ ...dialog, labelsText: event.target.value })} placeholder={t('physics, revision')} />
          <div className="cal-form-row"><label className="apps-field">{t('Due date')}<input type="date" className="v-field" value={dialog.date} onChange={event => setDialog({ ...dialog, date: event.target.value })} /></label>
            <label className="apps-field">{t('Time')}<input type="time" className="v-field" value={dialog.time} onChange={event => setDialog({ ...dialog, time: event.target.value })} /></label></div>
          <div className="cal-form-row"><label className="apps-field">{t('Priority')}<select className="v-field" value={dialog.priority} onChange={event => setDialog({ ...dialog, priority: event.target.value })}>{[1, 2, 3, 4].map(value => <option key={value} value={value}>{t(PRIORITY_LABEL[value])}</option>)}</select></label>
            <label className="apps-field">{t('Repeat')}<select className="v-field" value={dialog.recurrence} onChange={event => setDialog({ ...dialog, recurrence: event.target.value })}><option value="none">{t('Does not repeat')}</option><option value="daily">{t('Daily')}</option><option value="weekly">{t('Weekly')}</option><option value="monthly">{t('Monthly')}</option><option value="yearly">{t('Yearly')}</option></select></label></div>
          <label className="apps-field">{t('Assign to a workspace member')}<input type="email" className="v-field" value={dialog.assignedEmail} onChange={event => setDialog({ ...dialog, assignedEmail: event.target.value })} placeholder={t('name@example.com')} /></label>
          {error && <p className="files-dialog-error" role="alert">{error}</p>}
          <DialogFooter className="files-dialog-actions"><ProductAction variant="quiet" type="button" disabled={busy} onClick={() => setDialog(null)}>{t('Cancel')}</ProductAction><ProductAction variant="primary" type="submit" busy={busy} disabled={!dialog.title.trim()}>{dialog.task ? t('Save task') : t('Create task')}</ProductAction></DialogFooter>
        </form>}
      </DialogContent>
    </Dialog>
    {activeList && <ResourceShareDialog open={shareOpen} onOpenChange={setShareOpen} item={{ id: activeList.id, name: activeList.name }} workspaceId={ctx?.workspaceId} accountId={account?.id} t={t} locale={locale} />}
  </div>;
}

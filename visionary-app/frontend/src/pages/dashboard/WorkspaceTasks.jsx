import { useEffect, useMemo, useRef, useState } from 'react';
import { readTaskOrigin, taskDescription, taskNotesWithOrigin } from '@/lib/taskOrigin';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays, Check, CheckCircle2, ChevronDown, ChevronRight, Circle, CircleCheck, Clock, CornerDownRight, Download, ExternalLink, Mail, MoreVertical,
  Paperclip, Plus, Printer, Search, Star, Trash2, X,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { workspaceAppsCopy } from '@/lib/workspaceAppsCopy';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { createWorkspaceAppsClient } from '@/services/workspaceAppsClient';
import { createWorkspaceFilesClient } from '@/services/workspaceFilesClient';
import {
  cacheTaskSortPreference, readTaskSortPreference,
} from '@/services/continuityCache';
import ProductAction from '@/components/ui/ProductAction';
import { StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { downloadBlob } from '@/components/dashboard/WorkspaceAppsShared';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  TASK_SORTS, assignedTaskView, cleanTaskAssigneeEmail, cleanTaskTitle, dueValueForInput, filterTaskPeople, formatTaskAttachmentMeta,
  formatTaskDue, isTaskOverdue, isValidTaskEmail, moveListToFirstPatch, moveTaskInOrder, recurrencePatchValue,
  recurrenceSelectValue, recurrenceUnitKey, relativeDueLabel, removeTaskAttachment, reorderPositionPatches, repeatEndFields,
  resolveTaskListSelection, sortTasks, supportedTaskSorts, supportsTaskOrder, taskAssigneeInfo, taskAttachmentIds,
  taskCreateFields, taskCreateRequestBody, taskPeopleFromResponse, taskPersonInitials, taskRepeatEnd, taskUpdateFields,
  toLocalDateValue, toLocalTimeValue,
} from '@/lib/taskFormat';
import '@/styles/workspace-apps.css';
import '@/styles/workspace-tasks.css';
import '@/styles/tasks-google-material3.css';

const isKnownSort = id => TASK_SORTS.some(option => option.id === id);
const nativeRoutes = {
  document: '/dashboard/documents', note: '/dashboard/notes', sheet: '/dashboard/sheets', slide: '/dashboard/slides',
  form: '/dashboard/forms', canvas: '/dashboard/canvas', project: '/dashboard/projects',
};
const safeAvatarUrl = value => {
  const url = String(value || '').trim();
  return url && url.length <= 500 && /^https?:\/\//i.test(url) ? url : '';
};

function topLevelOnly(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  const ids = new Set(list.map(task => task.id));
  return list.filter(task => !task.parentId || !ids.has(task.parentId));
}

function uniqueTasks(...groups) {
  const seen = new Set();
  const out = [];
  for (const group of groups) {
    for (const task of group || []) {
      if (task?.id && !seen.has(task.id)) { seen.add(task.id); out.push(task); }
    }
  }
  return out;
}

function TaskAssigneeAvatar({ person, className = '' }) {
  const src = safeAvatarUrl(person?.photoURL);
  return <span className={`tasks-assignee-avatar ${className}`.trim()} aria-hidden="true">
    <span className="tasks-assignee-avatar-initials">{person?.initials || taskPersonInitials(person?.displayName, person?.email)}</span>
    {src && <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer"
      onError={event => { event.currentTarget.style.display = 'none'; }} />}
  </span>;
}

export default function WorkspaceTasks() {
  const { ctx } = useWorkspace();
  const { account } = useAuth();
  const locale = ctx?.locale || 'en';
  const t = useMemo(() => workspaceAppsCopy(locale), [locale]);
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const selectedListParam = params.get('list');
  const starredMode = selectedListParam === 'starred';
  const assignedMode = selectedListParam === 'assigned';
  const pseudoMode = starredMode || assignedMode;
  const deepTaskId = params.get('task');
  const newTask = params.get('new') === '1';
  const newTaskTitle = (params.get('title') || '').slice(0, 200);
  const newTaskNotes = (params.get('notes') || '').slice(0, 4000);

  const [selectedTaskId, setSelectedTaskId] = useState(deepTaskId);
  const [sortMode, setSortMode] = useState('my-order');
  const [completedOpen, setCompletedOpen] = useState(false);
  const [addTitle, setAddTitle] = useState('');
  const [addingSubtaskFor, setAddingSubtaskFor] = useState(null);
  const [subtaskDraft, setSubtaskDraft] = useState('');
  const [detailSubtaskDraft, setDetailSubtaskDraft] = useState('');
  const [listForm, setListForm] = useState(null);
  const [detail, setDetail] = useState({
    title: '', notes: '', date: '', time: '', allDay: false,
    repeatEndType: 'never', repeatEndDate: '', repeatEndCount: '',
  });
  const [focusedTaskId, setFocusedTaskId] = useState(null);
  const [draggingTaskId, setDraggingTaskId] = useState(null);
  const [dragOverTaskId, setDragOverTaskId] = useState(null);
  const [addBusy, setAddBusy] = useState(false);
  const [detailBusy, setDetailBusy] = useState(false);
  const [subtaskBusy, setSubtaskBusy] = useState(false);
  const [listBusy, setListBusy] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [taskMovingId, setTaskMovingId] = useState(null);
  const [error, setError] = useState('');
  const [snackbar, setSnackbar] = useState(null);
  const [snackbarBusy, setSnackbarBusy] = useState(false);
  const [attachmentTaskId, setAttachmentTaskId] = useState(null);
  const [attachmentQuery, setAttachmentQuery] = useState('');
  const [attachmentItems, setAttachmentItems] = useState([]);
  const [attachmentLoading, setAttachmentLoading] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [attachmentActionId, setAttachmentActionId] = useState(null);
  const [attachmentActionError, setAttachmentActionError] = useState('');
  const [assigneeSearch, setAssigneeSearch] = useState('');
  const [assigneeDirectoryTerm, setAssigneeDirectoryTerm] = useState('');
  const [assigneeFocused, setAssigneeFocused] = useState(false);
  const [assigneeBusy, setAssigneeBusy] = useState(false);
  const [moveOnCreateTaskId, setMoveOnCreateTaskId] = useState(null);

  const pageRef = useRef(null);
  const addInputRef = useRef(null);
  const detailPanelRef = useRef(null);
  const taskTriggerRef = useRef(null);
  const listFormInputRef = useRef(null);
  const pendingNotesRef = useRef('');
  const selectedIdRef = useRef(selectedTaskId);
  const snackbarTimerRef = useRef(null);

  const client = useMemo(() => createWorkspaceAppsClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId }), [account?.id, ctx?.workspaceId]);
  const filesClient = useMemo(() => createWorkspaceFilesClient({ getAccountId: () => account?.id, workspaceId: ctx?.workspaceId, onlineOnly: true }), [account?.id, ctx?.workspaceId]);
  const taskTransport = useMemo(() => createAuthTransport({ basePath: '/api' }), []);
  // Feature-detect the shared directory method so older clients keep a manual
  // email input; Chat contacts are a read-only fallback when available.
  const directoryMethod = typeof client.workspaceDirectory === 'function' ? client.workspaceDirectory.bind(client) : null;
  const contactsMethod = typeof client.messageContacts === 'function' ? client.messageContacts.bind(client) : null;
  const canLoadPeople = Boolean(directoryMethod || contactsMethod);

  async function loadDirectoryPeople(term, signal) {
    if (directoryMethod) {
      try {
        return await directoryMethod(term, signal);
      } catch (cause) {
        if (cause?.name === 'AbortError' || signal?.aborted) throw cause;
        if (!contactsMethod || ![404, 405].includes(cause?.status)) throw cause;
      }
    }
    if (contactsMethod) return contactsMethod(signal);
    return { people: [] };
  }

  const listsQuery = useQuery({
    queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'lists'],
    enabled: Boolean(account?.id && ctx?.workspaceId), retry: false,
    queryFn: ({ signal }) => client.taskLists(signal),
  });
  const lists = useMemo(() => listsQuery.data?.lists || [], [listsQuery.data]);
  const taskCapabilities = useMemo(() => listsQuery.data?.capabilities || {}, [listsQuery.data]);
  const canRepeatEnds = taskCapabilities.repeatEnds === true;
  const canMoveToList = taskCapabilities.moveToList === true;
  const canRestoreTasks = taskCapabilities.restore === true;
  const canAllDay = taskCapabilities.allDay === true;
  const canAttachments = taskCapabilities.attachments === true;
  const canListOrder = taskCapabilities.listOrder === true;
  const writableLists = useMemo(() => lists.filter(list => list.capability === 'owner' || list.capability === 'editor'), [lists]);
  const listParamValid = useMemo(() => Boolean(selectedListParam && lists.some(list => list.id === selectedListParam)), [lists, selectedListParam]);
  // Calendar's "Open in Tasks" deep link can arrive with ?list= or just ?task=.
  // Only look up the task's list when the URL does not already name a valid one.
  const deepListLookupNeeded = Boolean(deepTaskId && !pseudoMode && !listParamValid && listsQuery.isSuccess && lists.length > 0);
  const deepTaskLookupQuery = useQuery({
    queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'deep-list', deepTaskId],
    enabled: Boolean(account?.id && ctx?.workspaceId && deepListLookupNeeded), retry: false,
    queryFn: async ({ signal }) => {
      const results = await Promise.allSettled([
        client.tasks({ view: 'all' }, signal),
        client.tasks({ view: 'completed' }, signal),
      ]);
      const rows = results.flatMap(result => (result.status === 'fulfilled' && Array.isArray(result.value?.tasks) ? result.value.tasks : []));
      return uniqueTasks(rows);
    },
  });
  const deepLookupPending = deepListLookupNeeded && deepTaskLookupQuery.isPending;
  const resolvedListId = pseudoMode ? '' : (listParamValid
    ? selectedListParam
    : (deepListLookupNeeded
      ? (deepTaskLookupQuery.isPending ? '' : resolveTaskListSelection({ lists, listParam: selectedListParam, taskId: deepTaskId, lookupTasks: deepTaskLookupQuery.data || [] }))
      : resolveTaskListSelection({ lists, listParam: selectedListParam, taskId: '', lookupTasks: [] })));
  const activeList = pseudoMode ? null : (lists.find(list => list.id === resolvedListId) || null);
  const activeListName = pseudoMode ? t(assignedMode ? 'Assigned to me' : 'Starred tasks') : (activeList?.name || '');
  const canCreate = pseudoMode
    ? writableLists.length > 0 && (!assignedMode || Boolean(account?.email))
    : Boolean(activeList && (activeList.capability === 'owner' || activeList.capability === 'editor'));
  const canManageList = !pseudoMode && Boolean(activeList) && (activeList.capability === 'owner' || activeList.capability === 'editor');
  const canDeleteList = canManageList && !activeList.shared && !activeList.isDefault;
  const taskScopeId = pseudoMode ? (assignedMode ? 'assigned' : 'starred') : (activeList?.id || '');

  useEffect(() => {
    if (listsQuery.isPending || pseudoMode) return;
    if (listParamValid) return;
    if (deepLookupPending) return;
    const next = new URLSearchParams(params);
    if (resolvedListId) next.set('list', resolvedListId);
    else next.delete('list');
    if ((next.get('list') || '') === (params.get('list') || '')) return;
    setParams(next, { replace: true });
  }, [listsQuery.isPending, pseudoMode, listParamValid, deepLookupPending, resolvedListId, params, setParams]);

  useEffect(() => { if (deepTaskId) setSelectedTaskId(deepTaskId); }, [deepTaskId]);

  useEffect(() => {
    if (!newTask || listsQuery.isPending || !canCreate) return;
    if (newTaskTitle) setAddTitle(newTaskTitle);
    pendingNotesRef.current = newTaskNotes;
    const next = new URLSearchParams(params);
    next.delete('new'); next.delete('title'); next.delete('notes');
    setParams(next, { replace: true });
    addInputRef.current?.focus();
  }, [newTask, listsQuery.isPending, canCreate, newTaskTitle, newTaskNotes, params, setParams]);

  const tasksQuery = useQuery({
    queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'tasks', taskScopeId, 'open'],
    enabled: Boolean(account?.id && ctx?.workspaceId && taskScopeId), retry: false,
    // Keep the previous layout only while refreshing the same account, workspace
    // and list. Never show another list's tasks, even briefly.
    placeholderData: (previous, previousQuery) => {
      const key = previousQuery?.queryKey;
      if (key && key[1] === account?.id && key[2] === ctx?.workspaceId && key[4] === taskScopeId && key[5] === 'open') return previous;
    },
    queryFn: ({ signal }) => (assignedMode ? client.tasks({ view: 'assigned' }, signal)
      : starredMode ? client.tasks({ view: 'starred' }, signal)
      : client.tasks({ listId: activeList.id, view: 'all' }, signal)),
  });
  const completedQuery = useQuery({
    queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'tasks', taskScopeId, 'completed'],
    enabled: Boolean(account?.id && ctx?.workspaceId && activeList?.id && !pseudoMode), retry: false,
    placeholderData: (previous, previousQuery) => {
      const key = previousQuery?.queryKey;
      if (key && key[1] === account?.id && key[2] === ctx?.workspaceId && key[4] === taskScopeId && key[5] === 'completed') return previous;
    },
    queryFn: ({ signal }) => client.tasks({ listId: activeList.id, view: 'completed' }, signal),
  });

  const rawTasks = useMemo(() => {
    const list = tasksQuery.data?.tasks || [];
    if (assignedMode) return assignedTaskView(list, account);
    if (!starredMode) return list;
    // Starred tasks is a filter over the caller's lists. Apply it locally too
    // so an older server that ignores view=starred cannot leak every task.
    const ids = new Set(list.map(task => task.id));
    const topIds = new Set(list.filter(task => (!task.parentId || !ids.has(task.parentId)) && task.starred).map(task => task.id));
    return list.filter(task => topIds.has(task.id) || (task.parentId && topIds.has(task.parentId)));
  }, [tasksQuery.data, starredMode, assignedMode, account]);
  const rawCompleted = useMemo(() => completedQuery.data?.tasks || [], [completedQuery.data]);
  const allKnownTasks = useMemo(() => uniqueTasks(rawTasks, rawCompleted), [rawTasks, rawCompleted]);
  const supportedSorts = useMemo(() => supportedTaskSorts([...rawTasks, ...rawCompleted]), [rawTasks, rawCompleted]);
  const sortOptions = useMemo(() => TASK_SORTS.filter(option => supportedSorts.includes(option.id)), [supportedSorts]);
  const effectiveSort = supportedSorts.includes(sortMode) ? sortMode : 'my-order';
  const openTop = useMemo(() => sortTasks(topLevelOnly(rawTasks), effectiveSort), [rawTasks, effectiveSort]);
  const completedTop = useMemo(() => sortTasks(topLevelOnly(rawCompleted), effectiveSort), [rawCompleted, effectiveSort]);
  const hasCompletedTasks = completedTop.length > 0 || rawTasks.some(task => Boolean(task.completedAt));
  const selectedTask = allKnownTasks.find(task => task.id === selectedTaskId) || null;
  const originLink = readTaskOrigin(selectedTask?.notes);
  const selectedSubtasks = useMemo(() => (selectedTask ? allKnownTasks.filter(task => task.parentId === selectedTask.id) : []), [allKnownTasks, selectedTask]);

  const loading = listsQuery.isPending || deepLookupPending || (Boolean(taskScopeId) && tasksQuery.isPending);
  const refreshing = tasksQuery.isPlaceholderData || (!pseudoMode && Boolean(activeList?.id) && completedQuery.isPlaceholderData);
  const supportsOrder = supportsTaskOrder(openTop);
  const canReorderList = Boolean(canCreate && !pseudoMode && effectiveSort === 'my-order' && supportsOrder
    && openTop.length > 1 && openTop.every(task => Boolean(task.canEdit)));
  const repeatValue = selectedTask ? recurrenceSelectValue(selectedTask.recurrence) : 'none';
  const repeatDisabled = !selectedTask || !selectedTask.canEdit || detailBusy || !selectedTask.dueAt
    || Boolean(selectedTask.parentId) || Boolean(selectedTask.completedAt) || selectedSubtasks.length > 0;
  const canAddSubtaskToSelected = Boolean(selectedTask && selectedTask.canEdit && !selectedTask.parentId
    && !selectedTask.completedAt && !selectedTask.recurrence);
  const taskListValue = selectedTask?.listItemId || activeList?.id || lists[0]?.id || '';
  const taskListName = lists.find(list => list.id === taskListValue)?.name || activeList?.name || t('List');
  const attachTask = attachmentTaskId ? allKnownTasks.find(task => task.id === attachmentTaskId) || null : null;
  const selectedAttachments = useMemo(() => (selectedTask && Array.isArray(selectedTask.attachments) ? selectedTask.attachments : []), [selectedTask]);
  const hasAnyAssignee = useMemo(() => allKnownTasks.some(task => Boolean(task?.assignedEmail || task?.assignedUid)), [allKnownTasks]);
  const peopleQuery = useQuery({
    queryKey: [
      'apps-tasks', account?.id, ctx?.workspaceId, 'people',
      directoryMethod ? 'directory' : contactsMethod ? 'contacts' : 'none',
      directoryMethod ? assigneeDirectoryTerm : '',
    ],
    enabled: Boolean(account?.id && ctx?.workspaceId && canLoadPeople && (selectedTask || hasAnyAssignee)), retry: false, staleTime: 30000,
    queryFn: ({ signal }) => loadDirectoryPeople(directoryMethod ? assigneeDirectoryTerm : '', signal),
  });
  const people = useMemo(() => taskPeopleFromResponse(peopleQuery.data), [peopleQuery.data]);
  const assigneeInfo = useMemo(() => taskAssigneeInfo(selectedTask, people, account), [selectedTask, people, account]);
  const assigneeMatches = useMemo(
    () => filterTaskPeople(people, assigneeSearch, selectedTask?.assignedEmail || '').slice(0, 8),
    [people, assigneeSearch, selectedTask?.assignedEmail],
  );

  useEffect(() => {
    const timer = setTimeout(() => setAssigneeDirectoryTerm(assigneeSearch.trim().slice(0, 100)), 180);
    return () => clearTimeout(timer);
  }, [assigneeSearch]);

  useEffect(() => {
    if (!taskScopeId) { setSortMode('my-order'); return; }
    const saved = readTaskSortPreference(taskScopeId);
    setSortMode(isKnownSort(saved) ? saved : 'my-order');
  }, [taskScopeId]);

  useEffect(() => { selectedIdRef.current = selectedTaskId; }, [selectedTaskId]);

  useEffect(() => {
    if (!selectedTask) {
      setDetail({
        title: '', notes: '', date: '', time: '', allDay: false,
        repeatEndType: 'never', repeatEndDate: '', repeatEndCount: '',
      });
      return;
    }
    const end = taskRepeatEnd(selectedTask);
    setDetail({
      title: selectedTask.title || '',
      notes: taskDescription(selectedTask.notes),
      date: toLocalDateValue(selectedTask.dueAt),
      time: selectedTask.allDay ? '' : toLocalTimeValue(selectedTask.dueAt),
      allDay: Boolean(selectedTask.allDay),
      repeatEndType: end.type,
      repeatEndDate: end.date,
      repeatEndCount: end.count,
    });
  }, [
    selectedTask?.id, selectedTask?.title, selectedTask?.notes, selectedTask?.dueAt, selectedTask?.allDay,
    selectedTask?.recurrence, selectedTask?.repeatEndType, selectedTask?.repeatEndDate, selectedTask?.repeatEndCount,
  ]);

  useEffect(() => {
    setDetailSubtaskDraft('');
    setAddingSubtaskFor(null);
    setSubtaskDraft('');
    setAssigneeSearch('');
    setAssigneeFocused(false);
    setAttachmentActionError('');
    setAttachmentActionId(null);
  }, [selectedTaskId]);

  useEffect(() => () => {
    if (snackbarTimerRef.current) clearTimeout(snackbarTimerRef.current);
  }, []);

  useEffect(() => {
    if (!attachTask) return undefined;
    let cancelled = false;
    setAttachmentLoading(true);
    setAttachmentError('');
    const timer = setTimeout(() => {
      filesClient.list({ q: attachmentQuery.trim() }).then(result => {
        if (cancelled) return;
        const rows = Array.isArray(result?.items) ? result.items : [];
        setAttachmentItems(rows.filter(item => item && item.id && item.name
          && !['folder', 'tasklist', 'shortcut'].includes(item.kind)));
      }).catch(cause => {
        if (!cancelled) {
          setAttachmentItems([]);
          setAttachmentError(cause?.message || t('Files could not be loaded.'));
        }
      }).finally(() => { if (!cancelled) setAttachmentLoading(false); });
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [attachTask?.id, attachmentQuery, filesClient, t]);



  useEffect(() => {
    if (!selectedTaskId) return;
    const panel = detailPanelRef.current;
    if (!panel) return;
    panel.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
  }, [selectedTaskId, selectedTask?.id]);

  useEffect(() => {
    if (!listForm) return undefined;
    const frame = requestAnimationFrame(() => listFormInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [listForm?.mode]);

  function refresh() {
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'lists'] }),
      queryClient.invalidateQueries({ queryKey: ['apps-tasks', account?.id, ctx?.workspaceId, 'tasks'] }),
    ]);
  }

  function dismissSnackbar() {
    if (snackbarTimerRef.current) { clearTimeout(snackbarTimerRef.current); snackbarTimerRef.current = null; }
    setSnackbar(null);
  }

  function showSnackbar(message, action = null) {
    if (snackbarTimerRef.current) clearTimeout(snackbarTimerRef.current);
    setSnackbar({ message, ...(action || {}) });
    snackbarTimerRef.current = setTimeout(() => { snackbarTimerRef.current = null; setSnackbar(null); }, 8000);
  }

  async function runSnackbarAction() {
    if (!snackbar?.onAction || snackbarBusy) return;
    setSnackbarBusy(true);
    setError('');
    try {
      await snackbar.onAction();
      dismissSnackbar();
    } catch (cause) {
      setError(cause?.message || t('Task could not be updated.'));
      dismissSnackbar();
    } finally {
      setSnackbarBusy(false);
    }
  }

  function openAttachmentPicker(task) {
    if (!task || !canAttachments) return;
    setAttachmentTaskId(task.id);
    setAttachmentQuery('');
    setAttachmentItems([]);
    setAttachmentError('');
  }

  function closeAttachmentPicker() {
    setAttachmentTaskId(null);
    setAttachmentQuery('');
    setAttachmentItems([]);
    setAttachmentError('');
    setAttachmentBusy(false);
  }

  function clearDeepTaskParam() {
    if (!deepTaskId) return;
    const next = new URLSearchParams(params);
    next.delete('task');
    setParams(next, { replace: true });
  }

  function selectList(id) {
    setSelectedTaskId(null);
    setCompletedOpen(false);
    setListForm(null);
    setMoveOnCreateTaskId(null);
    setAddingSubtaskFor(null);
    setSubtaskDraft('');
    setAddTitle('');
    pendingNotesRef.current = '';
    setError('');
    setParams({ list: id });
  }

  function inspectTask(event, id) {
    const target = event?.currentTarget;
    taskTriggerRef.current = (target && typeof target.querySelector === 'function' ? target.querySelector('.tasks-row-title') : null) || target || null;
    setSelectedTaskId(id);
  }

  function closeDetails() {
    setSelectedTaskId(null);
    clearDeepTaskParam();
    taskTriggerRef.current?.focus?.();
  }

  function handleRowClick(event, task) {
    setFocusedTaskId(task.id);
    if (event.target instanceof Element && event.target.closest('button, input, a, [role="menu"]')) return;
    inspectTask(event, task.id);
  }

  function handleAddBlur() {
    if (!addTitle.trim()) {
      setAddTitle('');
      pendingNotesRef.current = '';
    }
  }

  // The shared client owns the full create payload (all-day, repeat ends,
  // attachments, star, assignee). Keep one authenticated-transport fallback
  // for older deployed servers that reject a field with HTTP 400.
  async function createTaskCompat(fields) {
    try {
      return await client.createTask(fields);
    } catch (cause) {
      if (cause?.status !== 400) throw cause;
      return taskTransport('/workspaces/' + encodeURIComponent(ctx?.workspaceId) + '/apps/tasks', {
        method: 'POST', accountId: account?.id,
        body: { version: 1, commandId: crypto.randomUUID(), ...taskCreateRequestBody(fields) },
      });
    }
  }

  async function submitAddTask(event) {
    event.preventDefault();
    if (!canCreate || addBusy) return;
    const title = cleanTaskTitle(addTitle);
    if (!title) return;
    const listId = pseudoMode ? writableLists[0]?.id : activeList?.id;
    const fields = taskCreateFields({
      title, notes: pendingNotesRef.current, starred: starredMode,
      ...(assignedMode && account?.email ? { assignedEmail: account.email } : {}),
    }, listId);
    if (!fields) return;
    setAddBusy(true); setError('');
    try {
      await createTaskCompat(fields);
      setAddTitle('');
      pendingNotesRef.current = '';
      await refresh();
      addInputRef.current?.focus();
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); }
    finally { setAddBusy(false); }
  }

  async function toggleComplete(task) {
    if (!task?.canComplete) return;
    setError('');
    try {
      await client.completeTask(task.id, !task.completedAt);
      if (pseudoMode && !task.completedAt && selectedTaskId === task.id) setSelectedTaskId(null);
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be updated.')); }
  }

  async function toggleStar(task) {
    if (!task?.canEdit) return;
    setError('');
    try {
      await client.updateTask(task.id, taskUpdateFields({ starred: !task.starred }));
      if (starredMode && task.starred && selectedTaskId === task.id) setSelectedTaskId(null);
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be updated.')); }
  }

  async function restoreTaskById(taskId) {
    await client.updateTask(taskId, taskUpdateFields({ restore: true }));
  }

  const isMissingLifecycle = cause => cause?.status === 404 || cause?.status === 405;

  // The shared native lifecycle currently covers document-style native kinds;
  // Tasks falls back to its own task routes (owned service handles tasklist ids)
  // until the shared authority admits tasklist items.
  async function renameTaskList(listId, name) {
    try {
      await client.renameItem(listId, name);
      return;
    } catch (cause) { if (!isMissingLifecycle(cause)) throw cause; }
    try {
      await client.updateTask(listId, taskUpdateFields({ title: name }));
      return;
    } catch (cause) { if (!isMissingLifecycle(cause)) throw cause; }
    await filesClient.rename(listId, name);
  }

  async function trashTaskList(listId) {
    try {
      await client.trashItem(listId);
      return { trashToken: null };
    } catch (cause) { if (!isMissingLifecycle(cause)) throw cause; }
    try {
      await client.deleteTask(listId);
      return { trashToken: null };
    } catch (cause) { if (!isMissingLifecycle(cause)) throw cause; }
    const receipt = await filesClient.trash(listId);
    return { trashToken: receipt?.trashToken || null };
  }

  async function restoreTaskList(listId, trashToken = null) {
    try {
      await client.restoreItem(listId);
      return;
    } catch (cause) { if (!isMissingLifecycle(cause)) throw cause; }
    try {
      await client.updateTask(listId, taskUpdateFields({ restore: true }));
      return;
    } catch (cause) { if (!isMissingLifecycle(cause)) throw cause; }
    await filesClient.restore(listId, undefined, trashToken || undefined);
  }

  async function removeTask(task) {
    if (!task?.canEdit) return;
    setError('');
    try {
      await client.deleteTask(task.id);
      if (selectedTaskId === task.id || (selectedTask && selectedTask.parentId === task.id)) {
        setSelectedTaskId(null);
        clearDeepTaskParam();
      }
      await refresh();
      showSnackbar(t('Task deleted'), canRestoreTasks ? {
        actionLabel: t('Undo'),
        onAction: async () => {
          await restoreTaskById(task.id);
          await refresh();
        },
      } : null);
    } catch (cause) { setError(cause?.message || t('Task could not be deleted.')); }
  }

  async function moveTaskToList(task, targetListId) {
    if (!task?.canEdit || !targetListId || !canMoveToList || targetListId === task.listItemId || taskMovingId) return;
    const targetList = lists.find(list => list.id === targetListId);
    if (!targetList || !['owner', 'editor'].includes(targetList.capability)) return;
    setError('');
    setTaskMovingId(task.id);
    try {
      await client.updateTask(task.id, taskUpdateFields({ listItemId: targetListId }));
      if (selectedTaskId === task.id && !pseudoMode && targetListId !== activeList?.id) {
        setSelectedTaskId(null);
        clearDeepTaskParam();
      }
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be updated.')); }
    finally { setTaskMovingId(null); }
  }

  async function saveDetailTitle() {
    if (!selectedTask || !selectedTask.canEdit || detailBusy) return;
    const taskId = selectedTask.id;
    const previousTitle = selectedTask.title || '';
    const title = cleanTaskTitle(detail.title);
    if (!title) {
      setDetail(current => ({ ...current, title: previousTitle }));
      return;
    }
    if (title === previousTitle) {
      if (detail.title !== title) setDetail(current => ({ ...current, title }));
      return;
    }
    setDetail(current => ({ ...current, title }));
    setDetailBusy(true); setError('');
    try {
      await client.updateTask(taskId, taskUpdateFields({ title }));
      await refresh();
    } catch (cause) {
      if (selectedIdRef.current === taskId) setDetail(current => ({ ...current, title: previousTitle }));
      setError(cause?.message || t('Task could not be saved.'));
    } finally { setDetailBusy(false); }
  }

  async function saveDetailNotes(removeLink = false) {
    if (!selectedTask || !selectedTask.canEdit || detailBusy) return;
    const notes = taskNotesWithOrigin(detail.notes, removeLink ? null : originLink);
    if (notes === (selectedTask.notes || '')) return;
    setDetailBusy(true); setError('');
    try {
      await client.updateTask(selectedTask.id, taskUpdateFields({ notes }));
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); }
    finally { setDetailBusy(false); }
  }

  async function saveDetailAssignee(rawEmail) {
    if (!selectedTask || !selectedTask.canEdit || assigneeBusy) return;
    const taskId = selectedTask.id;
    const email = cleanTaskAssigneeEmail(rawEmail);
    if (email && !isValidTaskEmail(email)) {
      setError(t('Enter a valid email address.'));
      return;
    }
    const currentEmail = cleanTaskAssigneeEmail(selectedTask.assignedEmail);
    if (currentEmail === email && (email || !selectedTask.assignedUid)) {
      setAssigneeSearch('');
      setAssigneeFocused(false);
      return;
    }
    setAssigneeBusy(true); setError('');
    try {
      await client.updateTask(taskId, taskUpdateFields({ assignedEmail: email }));
      setAssigneeSearch('');
      setAssigneeFocused(false);
      await refresh();
    } catch (cause) {
      if (selectedIdRef.current === taskId) setError(cause?.message || t('Assignment could not be updated.'));
    } finally { setAssigneeBusy(false); }
  }

  async function saveDetailDue(nextDate, nextTime, nextAllDay) {
    if (!selectedTask || !selectedTask.canEdit || detailBusy) return;
    const taskId = selectedTask.id;
    const previousDue = selectedTask.dueAt;
    const previousAllDay = Boolean(selectedTask.allDay);
    const date = nextDate || '';
    const requestedTime = date ? (nextTime || '') : '';
    const allDay = date ? Boolean(canAllDay && (nextAllDay || !requestedTime)) : false;
    const time = date && !allDay ? requestedTime : '';
    setDetail(current => ({ ...current, date, time, allDay }));
    const dueAt = dueValueForInput(date, time, allDay);
    const currentDue = previousDue ? Date.parse(previousDue) : null;
    const nextDue = dueAt ? Date.parse(dueAt) : null;
    const clearRecurrence = !dueAt && Boolean(selectedTask.recurrence);
    if (currentDue === nextDue && previousAllDay === allDay && !clearRecurrence) return;
    setDetailBusy(true); setError('');
    try {
      await client.updateTask(taskId, taskUpdateFields({
        dueAt,
        ...(canAllDay ? { allDay } : {}),
        ...(clearRecurrence ? { recurrence: null, ...(canRepeatEnds ? { repeatEndType: 'never', repeatEndDate: null, repeatEndCount: null } : {}) } : {}),
      }));
      await refresh();
    } catch (cause) {
      if (selectedIdRef.current === taskId) {
        setDetail(currentDetail => ({
          ...currentDetail,
          date: toLocalDateValue(previousDue),
          time: previousAllDay ? '' : toLocalTimeValue(previousDue),
          allDay: previousAllDay,
        }));
      }
      setError(cause?.message || t('Task could not be saved.'));
    } finally { setDetailBusy(false); }
  }

  async function saveRecurrence(value) {
    if (!selectedTask || !selectedTask.canEdit || detailBusy) return;
    const next = recurrencePatchValue(value);
    if (next && (!selectedTask.dueAt || selectedTask.parentId || selectedSubtasks.length > 0)) return;
    if ((selectedTask.recurrence || null) === next) return;
    setDetailBusy(true); setError('');
    try {
      await client.updateTask(selectedTask.id, taskUpdateFields({
        recurrence: next,
        ...(!next && canRepeatEnds ? { repeatEndType: 'never', repeatEndDate: null, repeatEndCount: null } : {}),
      }));
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); }
    finally { setDetailBusy(false); }
  }

  async function saveRepeatEnd(nextType, nextDate, nextCount) {
    if (!selectedTask || !selectedTask.canEdit || !canRepeatEnds || detailBusy) return;
    if (!selectedTask.recurrence) return;
    const fields = repeatEndFields({ type: nextType, date: nextDate, count: nextCount });
    if (!fields) return;
    if ((selectedTask.repeatEndType || 'never') === fields.repeatEndType
      && (selectedTask.repeatEndDate || '') === (fields.repeatEndDate || '')
      && (selectedTask.repeatEndCount || null) === (fields.repeatEndCount || null)) return;
    setDetailBusy(true); setError('');
    try {
      await client.updateTask(selectedTask.id, taskUpdateFields(fields));
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); }
    finally { setDetailBusy(false); }
  }

  async function addAttachmentToTask(task, item) {
    if (!task?.canEdit || !item?.id || attachmentBusy) return;
    const current = Array.isArray(task.attachments) ? task.attachments : [];
    if (taskAttachmentIds(current).includes(item.id)) return;
    setAttachmentBusy(true); setError('');
    try {
      const next = [...current, { itemId: item.id, name: item.name, mimeType: item.mimeType || '' }];
      await client.updateTask(task.id, taskUpdateFields({ attachments: next }));
      await refresh();
      closeAttachmentPicker();
    } catch (cause) { setAttachmentError(cause?.message || t('Task could not be saved.')); }
    finally { setAttachmentBusy(false); }
  }

  async function removeAttachmentFromTask(task, itemId) {
    if (!task?.canEdit || !itemId || detailBusy) return;
    setError('');
    try {
      await client.updateTask(task.id, taskUpdateFields({ attachments: removeTaskAttachment(task.attachments, itemId) }));
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); }
  }

  async function openTaskAttachment(attachment) {
    if (!attachment?.itemId || attachmentActionId) return;
    setAttachmentActionError('');
    setAttachmentActionId(attachment.itemId);
    try {
      let kind = typeof attachment.kind === 'string' ? attachment.kind : '';
      if (!kind) {
        // Older stored attachments only carry id/name/mime; resolve the kind once.
        const detail = await filesClient.detail(attachment.itemId);
        kind = detail?.item?.kind || '';
      }
      const route = nativeRoutes[kind];
      if (route) {
        navigate(route + '?item=' + encodeURIComponent(attachment.itemId));
        return;
      }
      if (kind === 'tasklist') {
        navigate('/dashboard/tasks?list=' + encodeURIComponent(attachment.itemId));
        return;
      }
      const { blob } = await filesClient.content(attachment.itemId, { download: true });
      downloadBlob(blob, attachment.name || 'attachment');
    } catch {
      setAttachmentActionError(t('Attachment is unavailable.'));
    } finally {
      setAttachmentActionId(null);
    }
  }

  function beginAddSubtask(taskId) {
    setAddingSubtaskFor(taskId);
    setSubtaskDraft('');
    requestAnimationFrame(() => document.getElementById(`task-subtask-input-${taskId}`)?.focus());
  }

  async function submitInlineSubtask(event, parent) {
    event.preventDefault();
    if (!parent || !parent.canEdit || parent.parentId || parent.recurrence || subtaskBusy) return;
    const title = cleanTaskTitle(subtaskDraft);
    if (!title) return;
    const fields = taskCreateFields({ title, parentId: parent.id }, parent.listItemId || activeList?.id);
    if (!fields) return;
    setSubtaskBusy(true); setError('');
    try {
      await createTaskCompat(fields);
      setSubtaskDraft('');
      setAddingSubtaskFor(null);
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); }
    finally { setSubtaskBusy(false); }
  }

  async function submitDetailSubtask(event) {
    event.preventDefault();
    if (!selectedTask || !canAddSubtaskToSelected || detailBusy) return;
    const title = cleanTaskTitle(detailSubtaskDraft);
    if (!title) return;
    const fields = taskCreateFields({ title, parentId: selectedTask.id }, selectedTask.listItemId || activeList?.id);
    if (!fields) return;
    setDetailBusy(true); setError('');
    try {
      await createTaskCompat(fields);
      setDetailSubtaskDraft('');
      await refresh();
    } catch (cause) { setError(cause?.message || t('Task could not be saved.')); }
    finally { setDetailBusy(false); }
  }

  function completedTargets(olderThanMs = null) {
    const cutoff = olderThanMs == null ? null : Date.now() - olderThanMs;
    const isOld = task => cutoff == null || (task.completedAt && Date.parse(task.completedAt) <= cutoff);
    const completedChildren = rawTasks.filter(task => task.completedAt && task.canEdit && isOld(task)
      && !completedTop.some(parent => parent.id === task.parentId || parent.id === task.id));
    return uniqueTasks(completedTop.filter(task => task.canEdit && isOld(task)), completedChildren);
  }

  const oldCompletedTargets = completedTargets(30 * 86400000);

  async function deleteCompletedTargets(targets, message) {
    if (!canCreate || listBusy || !targets.length) return;
    setListBusy(true); setError('');
    try {
      for (const task of targets) await client.deleteTask(task.id);
      await refresh();
      showSnackbar(t(message), canRestoreTasks ? {
        actionLabel: t('Undo'),
        onAction: async () => {
          for (const task of targets) await restoreTaskById(task.id);
          await refresh();
        },
      } : null);
    } catch (cause) {
      setError(cause?.message || t('Task could not be deleted.'));
      await refresh();
    } finally { setListBusy(false); }
  }

  async function deleteAllCompleted() {
    await deleteCompletedTargets(completedTargets(), 'Completed tasks deleted');
  }

  async function cleanUpOldTasks() {
    await deleteCompletedTargets(oldCompletedTargets, 'Old completed tasks deleted');
  }

  async function submitListForm(event) {
    event.preventDefault();
    if (!listForm || listBusy) return;
    const name = listForm.name.trim().slice(0, 100);
    if (!name) return;
    setListBusy(true); setError('');
    try {
      if (listForm.mode === 'create') {
        const pendingTaskId = moveOnCreateTaskId;
        const created = await client.createTaskList(name);
        setListForm(null);
        setMoveOnCreateTaskId(null);
        if (pendingTaskId && canMoveToList && created?.id) {
          try {
            await client.updateTask(pendingTaskId, taskUpdateFields({ listItemId: created.id }));
            if (selectedTaskId === pendingTaskId) { setSelectedTaskId(null); clearDeepTaskParam(); }
          } catch (moveCause) { setError(moveCause?.message || t('Task could not be updated.')); }
        }
        await refresh();
        if (created?.id) selectList(created.id);
      } else if (activeList) {
        await renameTaskList(activeList.id, name);
        setListForm(null);
        await refresh();
      }
    } catch (cause) {
      setError(cause?.message || t(listForm.mode === 'create' ? 'List could not be created.' : 'List could not be updated.'));
    } finally { setListBusy(false); }
  }

  async function deleteActiveList() {
    if (!activeList || !canDeleteList || listBusy) return;
    const listId = activeList.id;
    setListBusy(true); setError('');
    try {
      const trashReceipt = await trashTaskList(listId);
      setListForm(null); setSelectedTaskId(null); setAddingSubtaskFor(null); setCompletedOpen(false);
      await refresh();
      const next = new URLSearchParams(params);
      next.delete('list'); next.delete('task');
      setParams(next, { replace: true });
      showSnackbar(t('Task list is now deleted'), {
        actionLabel: t('Undo'),
        onAction: async () => {
          await restoreTaskList(listId, trashReceipt?.trashToken || null);
          await refresh();
          selectList(listId);
        },
      });
    } catch (cause) { setError(cause?.message || t('List could not be deleted.')); }
    finally { setListBusy(false); }
  }

  async function moveActiveListToFirst() {
    if (!activeList || !canListOrder || listBusy) return;
    const patch = moveListToFirstPatch(lists, activeList.id);
    if (!patch) return;
    setListBusy(true); setError('');
    try {
      try {
        await client.save(patch.id, patch.content, patch.expectedRevision);
      } catch (cause) {
        if (!isMissingLifecycle(cause)) throw cause;
        await client.updateTask(patch.id, taskUpdateFields({ position: patch.content.position }));
      }
      await refresh();
    } catch (cause) { setError(cause?.message || t('List could not be updated.')); }
    finally { setListBusy(false); }
  }

  function chooseSort(value) {
    if (!supportedSorts.includes(value)) return;
    setSortMode(value);
    cacheTaskSortPreference(taskScopeId, value);
  }

  function printList() {
    try { window.print(); } catch { /* printing unavailable */ }
  }

  function startTaskDrag(event, task) {
    if (!canReorderList || !task.canEdit || reordering) { event.preventDefault(); return; }
    setDraggingTaskId(task.id); setDragOverTaskId(null);
    try { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', task.id); } catch { /* drag data unavailable */ }
  }

  function endTaskDrag() { setDraggingTaskId(null); setDragOverTaskId(null); }

  function taskDragOver(event, task) {
    if (!draggingTaskId || !canReorderList || draggingTaskId === task.id) return;
    event.preventDefault();
    if (dragOverTaskId !== task.id) setDragOverTaskId(task.id);
  }

  async function persistOrder(orderedIds) {
    const patches = reorderPositionPatches(openTop, orderedIds);
    if (!patches.length) return;
    setReordering(true);
    try {
      for (const patch of patches) await client.updateTask(patch.id, taskUpdateFields({ position: patch.position }));
      await refresh();
    } catch (cause) {
      setError(cause?.message || t('Task could not be updated.'));
      await refresh();
    } finally { setReordering(false); }
  }

  async function dropTaskOnTask(event, target) {
    event.preventDefault();
    const id = draggingTaskId; endTaskDrag();
    if (!id || id === target.id || !canReorderList || reordering) return;
    const order = openTop.map(task => task.id);
    const nextOrder = moveTaskInOrder(order, id, target.id);
    if (nextOrder.join('|') === order.join('|')) return;
    await persistOrder(nextOrder);
  }

  // Keyboard shortcuts inside the page: Ctrl/Cmd+Alt+Enter adds a subtask to
  // the selected/focused task, s / + / = stars, s / - un-stars, Esc closes the
  // detail panel, and Ctrl/Cmd+P prints the current list.
  useEffect(() => {
    function onKeyDown(event) {
      if (event.defaultPrevented) return;
      if (pageRef.current && !pageRef.current.contains(document.activeElement)) return;
      const target = event.target;
      const typing = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
        || target.tagName === 'SELECT' || target.isContentEditable);
      const menuOpen = target instanceof Element && Boolean(target.closest('[role="menu"]'));
      if (typing || menuOpen) return;
      const shortcutTask = allKnownTasks.find(task => task.id === focusedTaskId) || selectedTask;
      if ((event.ctrlKey || event.metaKey) && event.altKey && event.key === 'Enter') {
        if (shortcutTask && shortcutTask.canEdit && !shortcutTask.parentId && !shortcutTask.completedAt && !shortcutTask.recurrence) {
          event.preventDefault();
          beginAddSubtask(shortcutTask.id);
        }
        return;
      }
      if (event.key === 'Escape') {
        if (selectedTaskId) { event.preventDefault(); closeDetails(); }
        else if (addingSubtaskFor) { setAddingSubtaskFor(null); setSubtaskDraft(''); }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && (event.key === 'p' || event.key === 'P')) {
        event.preventDefault();
        printList();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || !shortcutTask || !shortcutTask.canEdit) return;
      if (event.key === 's' || event.key === '+' || event.key === '=') {
        if (event.key === 's' ? true : !shortcutTask.starred) {
          event.preventDefault();
          void toggleStar(shortcutTask);
        }
      } else if (event.key === '-') {
        if (shortcutTask.starred) { event.preventDefault(); void toggleStar(shortcutTask); }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const now = new Date();

  function renderTaskRow(task, pool, completed) {
    const subtasks = pool.filter(row => row.parentId === task.id);
    const overdue = isTaskOverdue(task, now);
    const hasNotes = Boolean(task.notes && task.notes.trim());
    const hasAttachments = Array.isArray(task.attachments) && task.attachments.length > 0;
    const assignee = taskAssigneeInfo(task, people, account);
    const canDrag = !completed && canReorderList && Boolean(task.canEdit) && !reordering;
    const editingSubtask = addingSubtaskFor === task.id;
    const canAddSubtask = task.canEdit && !task.parentId && !task.completedAt && !task.recurrence;
    return <li key={task.id} className="tasks-row"
      data-selected={selectedTaskId === task.id || undefined}
      data-completed={task.completedAt || undefined}
      data-dragging={draggingTaskId === task.id || undefined}
      data-drag-over={dragOverTaskId === task.id || undefined}
      draggable={canDrag}
      onMouseDown={() => setFocusedTaskId(task.id)}
      onFocus={() => setFocusedTaskId(task.id)}
      onClick={event => handleRowClick(event, task)}
      onDragStart={completed ? undefined : event => startTaskDrag(event, task)}
      onDragEnd={completed ? undefined : endTaskDrag}
      onDragOver={completed ? undefined : event => taskDragOver(event, task)}
      onDragLeave={completed ? undefined : () => { if (dragOverTaskId === task.id) setDragOverTaskId(null); }}
      onDrop={completed ? undefined : event => void dropTaskOnTask(event, task)}
    >
      <div className="tasks-row-line">
        <button type="button" className="tasks-check" disabled={!task.canComplete}
          onClick={event => { event.stopPropagation(); void toggleComplete(task); }}
          aria-label={t(task.completedAt ? 'Mark incomplete' : 'Mark complete')} aria-pressed={Boolean(task.completedAt)}>
          {task.completedAt ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
        </button>
        <div className="tasks-row-body">
          <div className="tasks-row-title-line">
            <button type="button" className="tasks-row-title"
              onClick={event => { event.stopPropagation(); setFocusedTaskId(task.id); inspectTask(event, task.id); }}
              onKeyDown={event => { if (event.key === ' ') { event.preventDefault(); if (task.canComplete) void toggleComplete(task); } }}>
              <span dir="auto">{task.title}</span>
            </button>
            <div className="tasks-row-actions">
              <button type="button" className="tasks-icon-btn tasks-star" aria-pressed={Boolean(task.starred)}
                aria-label={t(task.starred ? 'Remove from starred' : 'Add to starred')}
                title={t(task.starred ? 'Remove from starred' : 'Add to starred')}
                disabled={!task.canEdit}
                onClick={event => { event.stopPropagation(); void toggleStar(task); }}>
                {task.starred ? <Star size={18} fill="currentColor" aria-hidden="true" /> : <Star size={18} aria-hidden="true" />}
              </button>
              {task.canEdit && <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="tasks-icon-btn tasks-row-menu-btn" aria-label={t('Task options')} title={t('Task options')}
                    onClick={event => event.stopPropagation()}>
                    <MoreVertical size={18} aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="tasks-menu tasks-row-menu" align="end" sideOffset={2} collisionPadding={8} lang={locale}>
                  {canAddSubtask && <DropdownMenuItem onSelect={() => beginAddSubtask(task.id)}>
                    <CornerDownRight aria-hidden="true" />{t('Add a subtask')}
                  </DropdownMenuItem>}
                  {canAttachments && <DropdownMenuItem onSelect={() => openAttachmentPicker(task)}>
                    <Paperclip aria-hidden="true" />{t('Add attachment')}
                  </DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => void toggleStar(task)}>
                    <Star fill={task.starred ? 'currentColor' : 'none'} aria-hidden="true" />
                    {t(task.starred ? 'Remove from starred' : 'Add to starred')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="tasks-menu-danger" onSelect={() => void removeTask(task)}>
                    <Trash2 aria-hidden="true" />{t('Delete')}
                  </DropdownMenuItem>
                  {canMoveToList && writableLists.length > 0 && <>
                    <DropdownMenuSeparator />
                    {writableLists.map(list => {
                      const current = task.listItemId === list.id;
                      return <DropdownMenuItem key={list.id} disabled={current || Boolean(taskMovingId)}
                        aria-label={t('Move to {list}', { list: list.name })}
                        onSelect={() => { if (!current) void moveTaskToList(task, list.id); }}>
                        {current ? <Check aria-hidden="true" /> : <span className="tasks-menu-check-spacer" aria-hidden="true" />}
                        {list.name}
                      </DropdownMenuItem>;
                    })}
                    <DropdownMenuItem onSelect={() => { setError(''); setMoveOnCreateTaskId(task.id); setListForm({ mode: 'create', name: '' }); }}>
                      <Plus aria-hidden="true" />{t('New list')}
                    </DropdownMenuItem>
                  </>}
                </DropdownMenuContent>
              </DropdownMenu>}
            </div>
          </div>
          {(task.dueAt || hasNotes || hasAttachments || assignee) && <div className="tasks-row-meta">
            {task.dueAt && <span className="tasks-due-chip" data-overdue={overdue || undefined} title={formatTaskDue(task.dueAt, locale, task.allDay)}>
              <Clock size={16} aria-hidden="true" />{relativeDueLabel(task.dueAt, now, locale)}
            </span>}
            {hasNotes && <button type="button" className="tasks-details-chip" aria-label={t('Details')} title={t('Details')}
              onClick={event => { event.stopPropagation(); inspectTask(event, task.id); }}>
              <Mail size={16} aria-hidden="true" />
            </button>}
            {hasAttachments && <button type="button" className="tasks-details-chip tasks-attachment-chip" aria-label={t('Attachment')} title={t('Attachment')}
              onClick={event => { event.stopPropagation(); inspectTask(event, task.id); }}>
              <Paperclip size={14} aria-hidden="true" />{task.attachments.length}
            </button>}
            {assignee && <button type="button" className="tasks-details-chip tasks-assignee-chip" data-assignee-self={assignee.isSelf || undefined}
              aria-label={`${t('Assigned to')}: ${assignee.label}`}
              title={assignee.displayName && assignee.email ? `${assignee.displayName} · ${assignee.email}` : assignee.label}
              onClick={event => { event.stopPropagation(); inspectTask(event, task.id); }}>
              <TaskAssigneeAvatar person={assignee} />
              <span className="tasks-assignee-chip-label" dir="auto">{assignee.isSelf ? t('Assigned to you') : assignee.label}</span>
            </button>}
          </div>}
        </div>
      </div>
      {subtasks.length > 0 && <ul className="tasks-subtasks">
        {subtasks.map(sub => <li key={sub.id} className="tasks-subtask-row" data-completed={sub.completedAt || undefined}>
          <button type="button" className="tasks-check tasks-subtask-check" disabled={!sub.canComplete}
            onClick={event => { event.stopPropagation(); void toggleComplete(sub); }}
            aria-label={t(sub.completedAt ? 'Mark incomplete' : 'Mark complete')} aria-pressed={Boolean(sub.completedAt)}>
            {sub.completedAt ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
          </button>
          <button type="button" className="tasks-subtask-title" onClick={event => { event.stopPropagation(); inspectTask(event, sub.id); }}>
            <span dir="auto">{sub.title}</span>
          </button>
        </li>)}
      </ul>}
      {editingSubtask && canAddSubtask && <form className="tasks-subtask-form" onSubmit={event => void submitInlineSubtask(event, task)}>
        <label className="tasks-sr-only" htmlFor={`task-subtask-input-${task.id}`}>{t('Add a subtask')}</label>
        <input id={`task-subtask-input-${task.id}`} className="tasks-subtask-input" autoFocus value={subtaskDraft} maxLength={200} autoComplete="off"
          disabled={subtaskBusy} placeholder={t('Add a subtask')}
          onChange={event => setSubtaskDraft(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setAddingSubtaskFor(null); setSubtaskDraft(''); } }} />
      </form>}
    </li>;
  }

  return <div className="v-page v-apps-page v-tasks-page" lang={locale} ref={pageRef}>
    <h1 className="tasks-sr-only">{t('Tasks')}</h1>
    <div className="tasks-workspace">
      <section className="tasks-list-pane" aria-busy={loading || refreshing || reordering || addBusy || detailBusy || assigneeBusy || listBusy || Boolean(taskMovingId) || undefined}>
        <header className="tasks-header">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="tasks-list-picker" disabled={listsQuery.isPending} aria-label={activeListName ? undefined : t('Lists')}>
                <span className="tasks-list-picker-name">{activeListName}</span>
                <ChevronDown size={20} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="tasks-menu tasks-list-picker-menu" align="start" sideOffset={4} collisionPadding={8} lang={locale}>
              <DropdownMenuRadioGroup value={pseudoMode ? (assignedMode ? 'assigned' : 'starred') : (activeList?.id || '')} onValueChange={value => selectList(value)}>
                {lists.map(list => <DropdownMenuRadioItem key={list.id} value={list.id}>{list.name}</DropdownMenuRadioItem>)}
                <DropdownMenuSeparator />
                <DropdownMenuRadioItem value="starred">{t('Starred tasks')}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="assigned">{t('Assigned to me')}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { setError(''); setMoveOnCreateTaskId(null); setListForm({ mode: 'create', name: '' }); }}>
                {t('Create a new list')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {listForm && <form className="tasks-list-form" onSubmit={submitListForm}>
            <label className="tasks-sr-only" htmlFor="tasks-list-name">{t('List name')}</label>
            <input id="tasks-list-name" ref={listFormInputRef} className="tasks-list-input" value={listForm.name} maxLength={100} autoComplete="off" autoFocus
              placeholder={t('List name')} disabled={listBusy}
              onChange={event => setListForm({ ...listForm, name: event.target.value })}
              onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setListForm(null); setMoveOnCreateTaskId(null); } }} />
            <button type="submit" className="tasks-text-btn" disabled={!listForm.name.trim() || listBusy}>{t('Done')}</button>
            <button type="button" className="tasks-icon-btn tasks-icon-btn-sm" aria-label={t('Cancel')} onClick={() => { setListForm(null); setMoveOnCreateTaskId(null); }}>
              <X size={16} aria-hidden="true" />
            </button>
          </form>}
        </header>
        <div className="tasks-divider" aria-hidden="true" />
        <form className="tasks-add-row" onSubmit={submitAddTask}>
          <span className="tasks-add-icon" aria-hidden="true">
            <CircleCheck size={20} />
            <Plus className="tasks-add-icon-plus" size={10} />
          </span>
          <label className="tasks-sr-only" htmlFor="tasks-add-input">{t('Add a task')}</label>
          <input id="tasks-add-input" ref={addInputRef} className="tasks-add-input" value={addTitle} maxLength={200} autoComplete="off"
            placeholder={t('Add a task')} disabled={!canCreate || addBusy} onChange={event => setAddTitle(event.target.value)}
            onBlur={handleAddBlur}
            onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setAddTitle(''); pendingNotesRef.current = ''; event.currentTarget.blur(); } }} />
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" className="tasks-icon-btn tasks-list-options-btn" aria-label={t('List options')} title={t('List options')}>
                <MoreVertical size={20} aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="tasks-menu tasks-list-options-menu" align="end" sideOffset={4} collisionPadding={8} lang={locale}>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t('Sort by')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="tasks-menu" sideOffset={4} collisionPadding={8} lang={locale}>
                  <DropdownMenuRadioGroup value={effectiveSort} onValueChange={chooseSort}>
                    {sortOptions.map(option => <DropdownMenuRadioItem key={option.id} value={option.id}>{t(option.label)}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              {canManageList && <DropdownMenuItem onSelect={() => { setError(''); setListForm({ mode: 'rename', name: activeList?.name || '' }); }}>
                {t('Rename list')}
              </DropdownMenuItem>}
              {canManageList && !activeList?.shared && (canDeleteList
                ? <DropdownMenuItem className="tasks-menu-danger" onSelect={() => void deleteActiveList()}>{t('Delete list')}</DropdownMenuItem>
                : activeList?.isDefault && <DropdownMenuItem disabled className="tasks-menu-danger tasks-menu-item-stacked">
                  <span>{t('Delete list')}</span>
                  <span className="tasks-menu-item-note">{t('The default list can’t be deleted')}</span>
                </DropdownMenuItem>)}
              {canManageList && canListOrder && lists.length > 1 && lists[0]?.id !== activeList?.id && (
                <DropdownMenuItem onSelect={() => void moveActiveListToFirst()}>{t('Move list to first position')}</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={printList}><Printer aria-hidden="true" />{t('Print list')}</DropdownMenuItem>
              <DropdownMenuItem disabled={!canCreate || !hasCompletedTasks || listBusy} onSelect={() => void deleteAllCompleted()}>
                {t('Delete all completed tasks')}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!canCreate || !oldCompletedTargets.length || listBusy} onSelect={() => void cleanUpOldTasks()}>
                {t('Clean up old tasks')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </form>
        {error && <div className="tasks-alert" role="alert">
          <span>{error}</span>
          <button type="button" className="tasks-icon-btn tasks-icon-btn-sm" aria-label={t('Close')} onClick={() => setError('')}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>}
        {loading && <WorkspaceSkeleton label={t('Loading…')} variant="compact" rows={3} />}
        {refreshing && !loading && <span className="tasks-sr-only" role="status">{t('Loading…')}</span>}
        {listsQuery.isError && <StateMessage title={t('Task lists could not be loaded.')} tone="error">
          <ProductAction onClick={() => listsQuery.refetch()}>{t('Try again')}</ProductAction>
        </StateMessage>}
        {tasksQuery.isError && !listsQuery.isError && <StateMessage title={t('Tasks could not be loaded.')} tone="error">
          <ProductAction onClick={() => tasksQuery.refetch()}>{t('Try again')}</ProductAction>
        </StateMessage>}
        {!loading && !listsQuery.isError && !tasksQuery.isError && openTop.length > 0 && <ul className="tasks-list tasks-open-list" inert={refreshing ? '' : undefined}>
          {openTop.map(task => renderTaskRow(task, rawTasks, false))}
        </ul>}
        {!loading && !listsQuery.isError && !tasksQuery.isError && openTop.length === 0 && completedTop.length === 0 && <div className="tasks-empty">
          <div className="tasks-empty-art" aria-hidden="true"><CircleCheck size={48} strokeWidth={1.2} /></div>
          <p className="tasks-empty-title">{t(assignedMode ? 'No tasks here' : starredMode ? 'No starred tasks' : 'No tasks yet')}</p>
          {!pseudoMode && <p className="tasks-empty-copy">{t('Add your to-dos and keep track of them across your workspace')}</p>}
        </div>}
        {!loading && !listsQuery.isError && !tasksQuery.isError && completedTop.length > 0 && <section className="tasks-completed-section">
          <button type="button" className="tasks-completed-toggle" aria-expanded={completedOpen} onClick={() => setCompletedOpen(open => !open)}>
            {completedOpen ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
            <span>{t('Completed')}</span>
          </button>
          {completedOpen && <ul className="tasks-list tasks-completed-list">
            {completedTop.map(task => renderTaskRow(task, rawCompleted, true))}
          </ul>}
        </section>}
      </section>
      {selectedTask && <>
        <button type="button" className="tasks-detail-backdrop" aria-label={t('Close')} tabIndex={-1} onClick={closeDetails} />
        <aside className="tasks-detail-panel" ref={detailPanelRef} tabIndex={-1} aria-label={t('Details')} lang={locale}>
          <div className="tasks-detail-head">
            <button type="button" className="tasks-check tasks-detail-check" disabled={!selectedTask.canComplete}
              onClick={() => void toggleComplete(selectedTask)}
              aria-label={t(selectedTask.completedAt ? 'Mark incomplete' : 'Mark complete')} aria-pressed={Boolean(selectedTask.completedAt)}>
              {selectedTask.completedAt ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
            </button>
            <label className="tasks-sr-only" htmlFor="task-detail-title">{t('Title')}</label>
            <textarea id="task-detail-title" className="tasks-detail-title" rows={1} maxLength={200} disabled={!selectedTask.canEdit}
              value={detail.title} onChange={event => setDetail(current => ({ ...current, title: event.target.value }))}
              onBlur={() => void saveDetailTitle()}
              onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setDetail(current => ({ ...current, title: selectedTask.title || '' }));
                  event.currentTarget.blur();
                }
              }} />
            <button type="button" className="tasks-icon-btn tasks-star tasks-detail-star" aria-label={t(selectedTask.starred ? 'Remove from starred' : 'Add to starred')}
              title={t(selectedTask.starred ? 'Remove from starred' : 'Add to starred')} aria-pressed={Boolean(selectedTask.starred)}
              disabled={!selectedTask.canEdit} onClick={() => void toggleStar(selectedTask)}>
              {selectedTask.starred ? <Star size={18} fill="currentColor" aria-hidden="true" /> : <Star size={18} aria-hidden="true" />}
            </button>
            <button type="button" className="tasks-icon-btn" aria-label={t('Close')} title={t('Close')} onClick={closeDetails}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="tasks-detail-body">
            {originLink && <div className="tasks-origin"><Link to={originLink.path} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} aria-hidden="true" />{t(originLink.label)}
            </Link>
              {selectedTask.canEdit && <button type="button" aria-label={t('Remove link')} title={t('Remove link')}
                disabled={detailBusy} onClick={() => void saveDetailNotes(true)}><X size={16} aria-hidden="true" /></button>}
            </div>}
            <div className="tasks-detail-field">
              <label htmlFor="task-detail-notes">{t('Description')}</label>
              <textarea id="task-detail-notes" className="tasks-detail-notes" rows={3} maxLength={originLink ? 3999 - originLink.path.length : 4000} placeholder={t('Add details')}
                readOnly={!selectedTask.canEdit} value={detail.notes}
                onChange={event => setDetail(current => ({ ...current, notes: event.target.value }))}
                onBlur={() => void saveDetailNotes()}
                onKeyDown={event => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setDetail(current => ({ ...current, notes: taskDescription(selectedTask.notes) }));
                    event.currentTarget.blur();
                  }
                }} />
            </div>
            <div className="tasks-detail-field tasks-detail-assignee">
              <label htmlFor="task-detail-assignee">{t('Assigned to')}</label>
              {assigneeInfo
                ? <div className="tasks-assignee-current">
                  <TaskAssigneeAvatar person={assigneeInfo} className="tasks-assignee-avatar-lg" />
                  <span className="tasks-assignee-identity">
                    <span className="tasks-assignee-name" dir="auto">{assigneeInfo.isSelf && !assigneeInfo.displayName ? t('Assigned to you') : assigneeInfo.label}</span>
                    {assigneeInfo.email && (assigneeInfo.displayName || (assigneeInfo.isSelf && !assigneeInfo.displayName)) && <span className="tasks-assignee-email" dir="auto">{assigneeInfo.email}</span>}
                    {assigneeInfo.isSelf && assigneeInfo.displayName && <span className="tasks-assignee-self">{t('Assigned to you')}</span>}
                  </span>
                  {selectedTask.canEdit && <button type="button" className="tasks-icon-btn tasks-icon-btn-sm"
                    aria-label={t('Unassign')} title={t('Unassign')} disabled={assigneeBusy}
                    onClick={() => void saveDetailAssignee(null)}>
                    <X size={14} aria-hidden="true" />
                  </button>}
                </div>
                : <span className="tasks-assignee-empty">{t('Unassigned')}</span>}
              {selectedTask.canEdit && <form className="tasks-assignee-form" onSubmit={event => {
                event.preventDefault();
                if (assigneeSearch.trim()) void saveDetailAssignee(assigneeSearch);
              }}>
                <input id="task-detail-assignee" type="email" className="tasks-assignee-input" value={assigneeSearch} maxLength={254}
                  autoComplete="off" inputMode="email" spellCheck={false} placeholder={t('Email address')} disabled={assigneeBusy}
                  onChange={event => setAssigneeSearch(event.target.value)}
                  onFocus={() => setAssigneeFocused(true)}
                  onBlur={() => setAssigneeFocused(false)}
                  onKeyDown={event => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setAssigneeSearch('');
                      setAssigneeFocused(false);
                      event.currentTarget.blur();
                    }
                  }} />
                <button type="submit" className="tasks-icon-btn tasks-icon-btn-sm tasks-assignee-submit"
                  aria-label={t('Assign to a workspace member')} title={t('Assign to a workspace member')}
                  disabled={assigneeBusy || !assigneeSearch.trim()}>
                  <Check size={16} aria-hidden="true" />
                </button>
              </form>}
              {selectedTask.canEdit && (assigneeFocused || assigneeSearch.trim()) && <div className="tasks-assignee-suggestions" role="listbox" aria-label={t('Search for people')}>
                {peopleQuery.isFetching && <span className="tasks-assignee-hint" role="status">{t('Loading…')}</span>}
                {peopleQuery.isError && <span className="tasks-assignee-hint tasks-assignee-hint-error">{t('People could not be loaded.')}</span>}
                {!peopleQuery.isFetching && !peopleQuery.isError && assigneeMatches.length === 0 && peopleQuery.isSuccess && canLoadPeople && (
                  <span className="tasks-assignee-hint">{people.length ? t('No matching people') : t('No people found.')}</span>
                )}
                {assigneeMatches.map(person => {
                  const personInfo = taskAssigneeInfo({ assignedUid: person.uid, assignedEmail: person.email }, people, account) || person;
                  const personLabel = personInfo.displayName || person.email;
                  return <button key={person.email} type="button" role="option" className="tasks-assignee-suggestion" disabled={assigneeBusy}
                    onMouseDown={event => { event.preventDefault(); void saveDetailAssignee(person.email); }}>
                    <TaskAssigneeAvatar person={personInfo} />
                    <span className="tasks-assignee-suggestion-text">
                      <span dir="auto">{personLabel}</span>
                      {personInfo.displayName && <small dir="auto">{person.email}</small>}
                    </span>
                  </button>;
                })}
              </div>}
              {selectedTask.canEdit && account?.email && cleanTaskAssigneeEmail(selectedTask.assignedEmail) !== cleanTaskAssigneeEmail(account.email) && (
                <button type="button" className="tasks-text-btn tasks-assign-self-btn" disabled={assigneeBusy}
                  onClick={() => void saveDetailAssignee(account.email)}>
                  {t('Assign to me')}
                </button>
              )}
            </div>
            <div className="tasks-detail-field">
              <span className="tasks-detail-label">{t(selectedTask.dueAt ? 'Date and time' : 'Add date/time')}</span>
              <div className="tasks-detail-datetime">
                <input type="date" className="tasks-detail-input" aria-label={t('Date')} value={detail.date}
                  disabled={!selectedTask.canEdit || detailBusy}
                  onChange={event => void saveDetailDue(event.target.value, detail.time, detail.allDay)} />
                <input type="time" className="tasks-detail-input" aria-label={t('Time')} value={detail.allDay ? '' : detail.time}
                  disabled={!selectedTask.canEdit || detailBusy || !detail.date || (canAllDay && detail.allDay)}
                  onChange={event => {
                    const time = event.target.value;
                    const allDay = canAllDay ? !time : false;
                    void saveDetailDue(detail.date, time, allDay);
                  }} />
              </div>
              {canAllDay && <label className="tasks-detail-allday">
                <input type="checkbox" checked={Boolean(detail.date && detail.allDay)} disabled={!selectedTask.canEdit || detailBusy || !detail.date}
                  onChange={event => {
                    const checked = event.target.checked;
                    const time = checked ? '' : (detail.time || '09:00');
                    void saveDetailDue(detail.date, time, checked);
                  }} />
                <span>{t('All day')}</span>
              </label>}
              {selectedTask.dueAt && Number.isFinite(Date.parse(selectedTask.dueAt)) &&
                <button type="button" className="tasks-text-btn" disabled={detailBusy || refreshing}
                  onClick={() => navigate('/dashboard/calendar?' + new URLSearchParams({
                    task: selectedTask.id, date: new Date(selectedTask.dueAt).toISOString(), view: 'day',
                  }).toString())}>
                  <CalendarDays size={16} aria-hidden="true" /> {t('Open in Calendar')}
                </button>}
            </div>
            <div className="tasks-detail-field">
              <label htmlFor="task-detail-repeat">{t('Repeat')}</label>
              <select id="task-detail-repeat" className="tasks-detail-input" value={repeatValue} disabled={repeatDisabled}
                onChange={event => void saveRecurrence(event.target.value)}>
                <option value="none">{t('Does not repeat')}</option>
                {['daily', 'weekly', 'monthly', 'yearly'].map(value => <option key={value} value={value}>
                  {`${t('Repeats every')} ${t(recurrenceUnitKey(value))}`}
                </option>)}
              </select>
              {canRepeatEnds && repeatValue !== 'none' && <div className="tasks-detail-repeat-ends">
                <label htmlFor="task-detail-repeat-ends">{t('Ends')}</label>
                <select id="task-detail-repeat-ends" className="tasks-detail-input" value={detail.repeatEndType}
                  disabled={repeatDisabled}
                  onChange={event => {
                    const type = event.target.value;
                    const date = type === 'on' ? (detail.repeatEndDate || detail.date || '') : detail.repeatEndDate;
                    const count = type === 'after' ? (detail.repeatEndCount || '3') : detail.repeatEndCount;
                    setDetail(current => ({ ...current, repeatEndType: type, repeatEndDate: date, repeatEndCount: count }));
                    if (type === 'never') void saveRepeatEnd('never', '', '');
                    else if (type === 'on' && date) void saveRepeatEnd('on', date, '');
                    else if (type === 'after' && count) void saveRepeatEnd('after', '', count);
                  }}>
                  <option value="never">{t('Never')}</option>
                  <option value="on">{t('On date')}</option>
                  <option value="after">{t('After')}</option>
                </select>
                {detail.repeatEndType === 'on' && <input type="date" className="tasks-detail-input" aria-label={t('Repeat end date')}
                  value={detail.repeatEndDate} disabled={repeatDisabled}
                  onChange={event => {
                    const value = event.target.value;
                    setDetail(current => ({ ...current, repeatEndDate: value, repeatEndType: value ? 'on' : 'never' }));
                    if (value) void saveRepeatEnd('on', value, '');
                    else void saveRepeatEnd('never', '', '');
                  }} />}
                {detail.repeatEndType === 'after' && <span className="tasks-repeat-after">
                  <input type="number" className="tasks-detail-input" min="1" max="999" aria-label={t('Repeat end occurrences')}
                    value={detail.repeatEndCount} disabled={repeatDisabled}
                    onChange={event => {
                      const value = event.target.value;
                      setDetail(current => ({ ...current, repeatEndCount: value }));
                      const count = Number(value);
                      if (Number.isInteger(count) && count >= 1 && count <= 999) void saveRepeatEnd('after', '', count);
                    }} />
                  <span>{t('occurrences')}</span>
                </span>}
              </div>}
            </div>
            <div className="tasks-detail-field">
              <label htmlFor="task-detail-list">{t('List')}</label>
              <select id="task-detail-list" className="tasks-detail-input" value={taskListValue}
                disabled={!selectedTask.canEdit || detailBusy || !canMoveToList || Boolean(taskMovingId)}
                onChange={event => void moveTaskToList(selectedTask, event.target.value)}>
                {lists.filter(list => ['owner', 'editor'].includes(list.capability) || list.id === taskListValue).map(list => <option key={list.id} value={list.id}>{list.name}</option>)}
                {taskListValue && !lists.some(list => list.id === taskListValue) && <option value={taskListValue}>{taskListName}</option>}
              </select>
            </div>
            {!selectedTask.parentId && <div className="tasks-detail-field tasks-detail-subtasks">
              {selectedSubtasks.length > 0 && <ul className="tasks-detail-subtask-list">
                {selectedSubtasks.map(sub => <li key={sub.id} data-completed={sub.completedAt || undefined}>
                  <button type="button" className="tasks-check tasks-subtask-check" disabled={!sub.canComplete}
                    onClick={() => void toggleComplete(sub)}
                    aria-label={t(sub.completedAt ? 'Mark incomplete' : 'Mark complete')} aria-pressed={Boolean(sub.completedAt)}>
                    {sub.completedAt ? <CheckCircle2 size={18} aria-hidden="true" /> : <Circle size={18} aria-hidden="true" />}
                  </button>
                  <button type="button" className="tasks-detail-subtask-title" onClick={() => setSelectedTaskId(sub.id)}>
                    <span dir="auto">{sub.title}</span>
                  </button>
                </li>)}
              </ul>}
              {canAddSubtaskToSelected && <form className="tasks-detail-subtask-form" onSubmit={event => void submitDetailSubtask(event)}>
                <label className="tasks-sr-only" htmlFor="task-detail-subtask">{t('Add a subtask')}</label>
                <input id="task-detail-subtask" value={detailSubtaskDraft} maxLength={200} autoComplete="off" placeholder={t('Add a subtask')}
                  disabled={detailBusy} onChange={event => setDetailSubtaskDraft(event.target.value)} />
              </form>}
            </div>}
            {(canAttachments || selectedAttachments.length > 0) && <div className="tasks-detail-field tasks-detail-attachments">
              <span className="tasks-detail-label">{t('Attachments')}</span>
              {selectedAttachments.length > 0 && <ul className="tasks-detail-attachment-list">
                {selectedAttachments.map(attachment => {
                  const meta = formatTaskAttachmentMeta(attachment);
                  const native = Boolean(nativeRoutes[attachment.kind]) || attachment.kind === 'tasklist';
                  const openLabel = `${t(native ? 'Open attachment' : 'Download attachment')}: ${attachment.name}`;
                  return <li key={attachment.itemId}>
                    <button type="button" className="tasks-attachment-open" aria-label={openLabel} title={openLabel}
                      disabled={attachmentActionId === attachment.itemId} onClick={() => void openTaskAttachment(attachment)}>
                      <Paperclip size={14} aria-hidden="true" />
                      <span className="tasks-attachment-text">
                        <span className="tasks-attachment-name" dir="auto">{attachment.name}</span>
                        {meta && <span className="tasks-attachment-meta" dir="auto">{meta}</span>}
                      </span>
                      {native ? <ExternalLink size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
                    </button>
                    {canAttachments && selectedTask.canEdit && <button type="button" className="tasks-icon-btn tasks-icon-btn-sm"
                      aria-label={t('Remove {name}', { name: attachment.name })} title={t('Remove {name}', { name: attachment.name })}
                      disabled={detailBusy} onClick={() => void removeAttachmentFromTask(selectedTask, attachment.itemId)}>
                      <X size={14} aria-hidden="true" />
                    </button>}
                  </li>;
                })}
              </ul>}
              {attachmentActionError && <div className="tasks-alert tasks-attachment-alert" role="alert">
                <span>{attachmentActionError}</span>
                <button type="button" className="tasks-icon-btn tasks-icon-btn-sm" aria-label={t('Close')} onClick={() => setAttachmentActionError('')}>
                  <X size={14} aria-hidden="true" />
                </button>
              </div>}
              {canAttachments && selectedTask.canEdit && <button type="button" className="tasks-text-btn tasks-add-attachment-btn"
                disabled={detailBusy} onClick={() => openAttachmentPicker(selectedTask)}>
                <Paperclip size={15} aria-hidden="true" />{t('Add attachment')}
              </button>}
            </div>}
            {selectedTask.canEdit && <div className="tasks-detail-actions">
              <button type="button" className="tasks-delete-btn" disabled={detailBusy} onClick={() => void removeTask(selectedTask)}>
                <Trash2 size={15} aria-hidden="true" />{t('Delete')}
              </button>
            </div>}
          </div>
        </aside>
      </>}
    </div>
    {snackbar && <div className="tasks-snackbar" role="status" aria-live="polite">
      <span>{snackbar.message}</span>
      {snackbar.onAction && <button type="button" className="tasks-snackbar-action" disabled={snackbarBusy}
        onClick={() => void runSnackbarAction()}>{snackbar.actionLabel || t('Undo')}</button>}
    </div>}
    {attachTask && canAttachments && <div className="tasks-attachment-backdrop" role="presentation" onClick={closeAttachmentPicker}>
      <div className="tasks-attachment-dialog" role="dialog" aria-modal="true" aria-label={t('Add attachment')} onClick={event => event.stopPropagation()}>
        <div className="tasks-attachment-head">
          <h2>{t('Add attachment')}</h2>
          <button type="button" className="tasks-icon-btn" aria-label={t('Close')} title={t('Close')} onClick={closeAttachmentPicker}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <label className="tasks-attachment-search">
          <Search size={16} aria-hidden="true" />
          <input value={attachmentQuery} maxLength={100} autoFocus placeholder={t('Search Files')} aria-label={t('Search Files')}
            onChange={event => setAttachmentQuery(event.target.value)} />
        </label>
        {attachmentError && <div className="tasks-alert" role="alert"><span>{attachmentError}</span></div>}
        {attachmentLoading && <span className="tasks-attachment-status" role="status">{t('Loading…')}</span>}
        {!attachmentLoading && !attachmentError && attachmentItems.length === 0 && <p className="tasks-attachment-empty">{t('No matching files.')}</p>}
        {attachmentItems.length > 0 && <ul className="tasks-attachment-list">
          {attachmentItems.map(item => {
            const already = taskAttachmentIds(attachTask.attachments).includes(item.id);
            return <li key={item.id}>
              <button type="button" className="tasks-attachment-option" disabled={already || attachmentBusy}
                onClick={() => void addAttachmentToTask(attachTask, item)}>
                <Paperclip size={15} aria-hidden="true" />
                <span dir="auto">{item.name}</span>
                {already && <Check size={15} aria-hidden="true" />}
              </button>
            </li>;
          })}
        </ul>}
      </div>
    </div>}
  </div>;
}

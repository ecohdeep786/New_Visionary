import { SearchField, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { TeacherAccess, usePersonalTeacher } from '@/components/dashboard/TeacherStudio';
import ReadRecovery, { RetryRead } from '@/components/dashboard/ReadRecovery';
import { readFailure, recoveryText } from '@/lib/readRecovery';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { onlineManager, useInfiniteQuery, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, Ellipsis, ArrowLeftRight, ChevronDown, ChevronRight, CircleCheck, ClipboardCheck, Clock, NotebookPen, Plus, Laptop, Monitor, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { activeClasswork, classroomId, classroomLink, classroomRole, classroomSelection, selectedClassListLink, gradebookParams, loadClassroomPage, reviewParams } from '@/services/classroomClient';
import { earlierClassroomStudyLink, earlierClassroomSubmissionLink } from '@/services/localMigrationClient';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import ClassroomStudyArchive from '@/components/dashboard/ClassroomStudyArchive';
import { dateLocale } from '@/lib/datetime';
import { classroomCopy } from '@/lib/classroomCopy';
import { workspaceText } from '@/lib/workspaceStrings';
import { classroomAvatarHue, classroomDeviceKind, classroomDeviceName } from '@/lib/classroomDevice';
import { WorkspaceWriteContext } from '@/lib/workspaceWrites';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { useClassroomPages } from '@/hooks/useClassroomPages';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';
import ProductAction from '@/components/ui/ProductAction';
import SubjectGlyph from '@/components/ui/SubjectGlyph';
import TeachingDesk, { TeachingSections } from '@/components/dashboard/TeachingDesk';
import { collect, sortByDeadline } from '@/lib/teacherCalendar';
import { filterAssignments } from '@/lib/teacherReview';
import ClassBanner from '@/components/ui/ClassBanner';
import ClassDeadlines from '@/components/dashboard/ClassDeadlines';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import { AvatarFace } from '@/components/ProfileAvatar';
import ClassCodePanel from '@/components/dashboard/ClassCodePanel';
import ClassAnnouncements from '@/components/dashboard/ClassAnnouncements';
import WorkspaceInvite from '@/components/dashboard/WorkspaceInvite';
import { applyAssignmentLifecycle, cancelDeniedRead, classroomRefreshDelay, learnerAssignment, LearnerTextRecovery,
  scheduleClassroomRefresh, watchClassroomAccess } from '@/components/dashboard/classroomUpdates';
import { joinRequestOptions, pendingStudents, refreshClassMembership, refreshJoinRequests } from '@/components/dashboard/classJoinRequests';
import ClassJoinApproval from '@/components/dashboard/ClassJoinApproval';
import ClassStudio, { ClassSessionButton, ScreenShareNotice, Sheet } from '@/components/dashboard/ClassStudio';
import { useClassStudio } from '@/hooks/useClassStudio';
import { ArchivedClasses, ClassActions } from '@/components/dashboard/ClassManagement';
import ClassCreationPreview from '@/components/dashboard/ClassCreationPreview';
import ClassCoverEditor from '@/components/dashboard/ClassCoverEditor';
import { AssignmentDraftPanel, ClassroomSubmissionPanel, PublishedClasswork, learnerClassworkStateName } from '@/components/dashboard/ClassroomWorkPanels';
import { AssignmentDueDate } from '@/components/dashboard/ClassroomAssessment';
import ClassroomGradebook from '@/components/dashboard/ClassroomGradebook';
import ClassroomReviewQueue from '@/components/dashboard/ClassroomReviewQueue';
import ClassroomStudyPanel from '@/components/dashboard/ClassroomStudyPanel';
import TeacherPreparation from '@/components/dashboard/TeacherPreparation';
import ClassroomLive3d from '@/components/dashboard/ClassroomLive3d';
import { useHostedWorktree } from '@/lib/workspace-host-context';
import { useClassroomConnection } from '@/hooks/useClassroomLive3d';
import { ClassroomLibrary } from '@/components/dashboard/ClassroomCurriculumLibrary';
import '@/styles/classroom.css';

// Initial server-rendered data is single-use. Navigating back to the original
// route must revalidate access instead of reviving a revoked server snapshot.
const usedClassroomSeeds = new WeakSet();
const unavailable = failure => [400, 401, 403, 404, 409, 410].includes(failure?.status);
const actionMessage = (action, t) => action.notice && <p className="v-notice" role="alert">{t(action.notice)}</p>;
const joinCode = value => String(value ?? '').replace(/\D/g, '').slice(0, 8);

function DeviceIcon({ device, size = 14 }) {
  const Icon = device === 'tablet' ? Tablet : device === 'phone' ? Smartphone : device === 'desktop' ? Monitor : Laptop;
  return <Icon size={size} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />;
}

const PrivatePlanner = lazy(() => import('@/components/student/StudentAsk'));

export default function AccountClassroom({ prepare = false }) {
  const { ctx, workspace } = useWorkspace();
  const { account } = useAuth();
  const location = useLocation();
  const [params] = useSearchParams();
  if (!ctx) return null;
  const key = JSON.stringify([ctx.personId, ctx.workspaceId]);
  const archiveAllowed = classroomRole(ctx.role) === 'learner' && workspace?.isPersonal && workspace.role === 'OWNER' &&
    account?.account_features?.classroom_study_transfer === true;
  const view = params.get('view');
  if (location.pathname === '/dashboard/classes' && ['earlier-study', 'earlier-submissions'].includes(view)) {
    return <ClassroomStudyArchive key={key + view} scope={ctx} allowed={Boolean(archiveAllowed)} submissions={view === 'earlier-submissions'} />;
  }
  return <ClassroomPage key={key} scope={ctx} prepare={prepare} archiveAllowed={archiveAllowed} />;
}

function ClassroomPage({ scope, prepare, archiveAllowed }) {
  const hostedWorktree = useHostedWorktree();
  const privateTools = usePersonalTeacher();
  const { workspaceId, role, locale } = scope;
  const t = classroomCopy(locale);
  const { classId } = useParams();
  const [params] = useSearchParams();
  const selectedClass = !classId && !prepare && role === 'student' && classroomId(params.get('selected')) ? params.get('selected') : null;
  const selection = classroomSelection(params);
  const { tab, assignmentId, submissionId, study, studyVersion } = selection;
  const filterStatus = selection.gradebookFilters?.status;
  const filterAssignment = selection.gradebookFilters?.assignmentId ?? null;
  const reviewLearner = selection.reviewFilters?.learnerId ?? null;
  const reviewAfter = selection.reviewFilters?.after ?? null;
  const reviewed = selection.reviewFilters?.reviewed ?? false;
  const location = useLocation();
  const navigate = useNavigate();
  const { serverSession } = useAuth();
  const seed = serverSession?.path === location.pathname + location.search &&
    serverSession.classroom?.workspaceId === workspaceId && !usedClassroomSeeds.has(serverSession.classroom)
      ? serverSession.classroom : null;
  useEffect(() => { if (seed) usedClassroomSeeds.add(seed); }, [seed]);
  const key = JSON.stringify([classId, tab, assignmentId, submissionId, study, studyVersion, filterStatus, filterAssignment, reviewLearner, reviewAfter, reviewed, selectedClass]);
  const [state, setState] = useState({ key, ...seed, connectionVersion: 0 });
  const [refresh, setRefresh] = useState(0);
  const reading = useRef(null);
  const recovery = useRef(null);
  const rememberText = useCallback(text => {
    const entry = { key, text };
    recovery.current = entry;
    return () => { if (recovery.current === entry) recovery.current = null; };
  }, [key]);
  const denied = useCallback(error => {
    const text = error?.status === 404 && recovery.current?.key === key ? recovery.current.text : undefined;
    return { key, unavailable: true, failure: readFailure(error), text };
  }, [key]);
  const onAccessDenied = useCallback(error => {
    cancelDeniedRead(reading, key);
    // Capture only this learner's unsaved text before removing the editor and its recovery registration.
    const blocked = denied(error);
    setState(current => current.key === key ? blocked : current);
  }, [denied, key]);
  const [connection, setConnection] = useState({ online: true, version: 0 });
  const { online, version: connectionVersion } = connection;
  const initial = useRef(seed ? key : null);
  const client = useClassroomClient(scope);
  useEffect(() => {
    const update = online => setConnection(current => current.online === online ? current
      : { online, version: current.version + Number(!online) });
    const unsubscribe = onlineManager.subscribe(update);
    update(onlineManager.isOnline());
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!online || !classroomRole(role) || prepare && role !== 'teacher') return;
    if (initial.current === key && refresh === 0 && connectionVersion === 0) {
      initial.current = null;
      return;
    }
    const controller = new AbortController();
    reading.current = { controller, key };
    const gradebookFilters = filterStatus === undefined ? null : { status: filterStatus, assignmentId: filterAssignment };
    const reviewFilters = tab === 'review' ? { learnerId: reviewLearner, assignmentId: filterAssignment, after: reviewAfter, reviewed } : null;
    loadClassroomPage(client, classId, { tab, assignmentId, submissionId, study, studyVersion, gradebookFilters, reviewFilters }, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      reading.current = null;
      setState(current => ({ key, connectionVersion,
        data: current.key === key ? applyAssignmentLifecycle(data, current.data, learnerAssignment(current.data)?.lifecycle) : data }));
    }).catch(error => {
      if (controller.signal.aborted) return;
      reading.current = null;
      const failure = readFailure(error);
      if (unavailable(error)) setState(denied(error));
      else setState(current => ({ key, retry: true, failure, data: current.key === key ? current.data : undefined }));
    });
    return () => { reading.current = null; controller.abort(); };
  }, [classId, client, denied, key, prepare, role, refresh, tab, assignmentId, submissionId, study, studyVersion, filterStatus, filterAssignment,
    reviewLearner, reviewAfter, reviewed, online, connectionVersion]);
  const reload = useCallback(() => {
    setState(current => current.retry ? { ...current, retry: false } : current);
    setRefresh(value => value + 1);
  }, []);
  /* The invite sheet approves requests without owning this page's read. Let it
     ask for a fresh class record so the learner count and roster agree with the
     sheet that just closed. */
  useEffect(() => {
    const refreshClassroom = () => reload();
    window.addEventListener('visionary:classroom-changed', refreshClassroom);
    return () => window.removeEventListener('visionary:classroom-changed', refreshClassroom);
  }, [reload]);
  const onStep = useCallback(step => {
    if (!classId || !submissionId || params.get('step') === step) return;
    navigate(classroomLink(classId, { tab, assignment: assignmentId, submission: submissionId, step }), { replace: true });
  }, [assignmentId, classId, navigate, params, submissionId, tab]);
  const view = state.key === key ? state : null;
  useEffect(() => {
    const delay = classroomRefreshDelay({ role, classId, tab, prepare, online, view });
    if (delay) return scheduleClassroomRefresh(delay, () => {
      if (!reading.current && onlineManager.isOnline()) reload();
    }, { backoff: view.retry });
    if (!classId || !online || !view?.data || prepare) return;
    const teacherReview = role === 'teacher' && view.data.submission?.role === 'teacher';
    if (classroomRole(role) !== 'learner' && !teacherReview) return;
    return watchClassroomAccess(client, classId, onAccessDenied, scheduleClassroomRefresh, view.failure, { data: view.data, onLifecycle: lifecycle => {
      setState(current => {
        if (current.key !== key) return current;
        const data = applyAssignmentLifecycle(current.data, view.data, lifecycle);
        return data === current.data ? current : { ...current, data };
      });
    } });
  }, [classId, client, onAccessDenied, online, prepare, reload, role, tab, view, key]);
  const allowed = classroomRole(role) && (!prepare || role === 'teacher');
  const back = classId
    ? tab === 'review' && submissionId && role === 'teacher' && classroomId(classId)
      ? { to: classroomLink(classId, { tab: 'review' }), label: t('Back to submissions') }
      : { to: '/dashboard/classes', label: t('Back to classes') }
    : role === 'student' || role === 'professional'
      ? { to: '/dashboard/learn', label: workspaceText(locale, 'learn') }
      : { to: '/dashboard/ask', label: workspaceText(locale, 'ask') };
  const managing = role === 'teacher' && !prepare;
  const room=state.data?.detail?.classroom;
  const liveClient=useClassroomConnection({scope,classId,
    enabled:Boolean(!hostedWorktree && allowed && classId && room?.classId===classId && !room.archived && (managing || role==='student'))});
  const studio=useClassStudio(client,classId, assignmentId || submissionId ? 'Classwork' :
    tab==='library'?'Library':tab==='assignments'?'Assignments':'Classroom',
    Boolean(allowed && online && classroomId(classId) && (managing || role==='student') && !view?.unavailable && !(room?.classId===classId && room.archived)));
  const writeStatus = !online ? 'offline' : view?.retry ? 'retry' : view?.connectionVersion !== connectionVersion ? 'checking' : 'ready';
  if (privateTools && !classId && !params.has('lesson') &&
      ((prepare && params.has('thread')) || (online && view?.failure?.status===404))) {
    if (prepare) return <Suspense fallback={<WorkspaceSkeleton label={t('Opening lesson drafts…')}/>}>
      <PrivatePlanner teacher prepare accountId={scope.personId} workspaceId={workspaceId} source="plan=1" locale={locale}/>
    </Suspense>;
    return <div className="v-page v-class-main" lang={locale}>
      <h1 className="v-title">{t('Classes')}</h1>
      <TeacherAccess locale={locale} onRetry={reload}/>
    </div>;
  }
  return <WorkspaceWriteContext.Provider value={classId || prepare || managing ? writeStatus : null}>
    <div className={role === 'student' || managing ? 'v-page v-classroom v-class-main' : prepare ? 'v-page v-classroom v-prepare-page' : 'v-page v-classroom'} lang={locale}>
      {allowed && (classId || prepare || managing || role === 'student') && view?.data && writeStatus !== 'ready' && <div className="v-notice v-classroom-card">
        <p role="status">{t(writeStatus === 'offline' ? 'You are offline. Reconnect to save classroom changes.'
          : writeStatus === 'retry' ? 'Your classroom changes are paused. Retry to check the saved work.' : 'Checking saved classroom work…')}</p>
        {writeStatus === 'retry' && <RequestReference id={view.failure?.requestId} locale={locale} />}
        {writeStatus === 'retry' && <RetryRead locale={locale} error={view.failure} onRetry={reload} label={t('Retry')} />}
      </div>}
      <ScreenShareNotice studio={studio} t={t} hasRoom={Boolean(allowed && view?.data && classId && !room?.archived)} />
      {allowed && view?.data ? classId
        ? <LearnerTextRecovery.Provider value={learnerAssignment(view.data) ? rememberText : null}>
          <ClassroomRoom studio={studio} scope={scope} liveClient={liveClient} student={role === 'student'} listLink={role === 'student' ? selectedClassListLink(classId) : '/dashboard/classes'} view={view.data} selection={selection} client={client} locale={locale} t={t} reload={reload} onStep={onStep} onAccessDenied={onAccessDenied} />
        </LearnerTextRecovery.Provider>
        : <ClassroomList key={selectedClass} selectedClass={selectedClass} list={view.data.list} client={client} prepare={prepare} t={t} locale={locale} scope={scope} archiveAllowed={archiveAllowed} />
        : <section className="v-class-read-state">
          <h1 className="v-title">{t(prepare && allowed ? 'Prepare a lesson' : 'Classes')}</h1>
          {!allowed || view?.unavailable || view?.retry || !online
            ? <ReadRecovery error={view?.failure} blocked={!allowed || view?.unavailable} offline={!online}
              item={Boolean(classId)} alternative={back} onRetry={reload} retryLabel={t('Retry')}
              title={!classId ? recoveryText(locale, prepare ? 'teaching' : 'classes')
                : t(view?.unavailable ? assignmentId || submissionId ? 'This assignment is unavailable.' : 'This classroom is unavailable.'
                  : 'The classroom could not be loaded.')} />
            : <WorkspaceSkeleton label={t('Opening classroom…')} />}
          {allowed && classroomRole(role) === 'learner' && view?.unavailable && view.text &&
            <label className="v-classroom-field">{t('Copy your unsaved text before leaving this page.')}
              <textarea className="v-field" rows={5} readOnly dir="auto" value={view.text} />
            </label>}
        </section>}
    </div>
  </WorkspaceWriteContext.Provider>;
}

// An empty collection opens directly into its first task. On a populated page
// the inline form keeps the collection and any typed values in place.
function TeachingComposer({ id, populated, children, label, busy, t, heading, enabled = true, onClose }) {
  const { hash } = useLocation();
  const [open, setOpen] = useState(enabled && hash === '#' + id);
  const button = useRef(null);
  const fields = useRef(null);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => fields.current?.querySelector('input:enabled')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);
  function close() {
    if (busy) return;
    setOpen(false);
    button.current?.focus();
    onClose?.();
  }
  if (!enabled) return children;
  return <div className="teaching-composer" onKeyDown={event => {
    if (event.key === 'Escape' && open && populated && !event.nativeEvent.isComposing) close();
  }}>
    <div className="teaching-compose-heading">
    {heading}
    {populated && <ProductAction ref={button} variant={open ? 'quiet' : 'primary'}
      aria-controls={id} aria-expanded={open} disabled={busy} onClick={open ? close : () => setOpen(true)}>
      {!open && <Plus size={18} aria-hidden="true" />}{open ? t('Cancel') : label}
    </ProductAction>}
    </div>
    <div id={id} ref={fields} hidden={populated && !open}>{children}</div>
  </div>;
}

function ClassroomList({ list, client, prepare, t, locale, scope, archiveAllowed, selectedClass }) {
  const [params] = useSearchParams();
  const view = params.get('view');
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [code, setCode] = useState('');
  const [additional, setAdditional] = useState(null);
  const action = useClassroomCommand();
  const teacher = list.role === 'teacher';
  const [notice, setNotice] = useState('');
  function changed(phase) {
    setAdditional(null);
    setNotice(t(phase === 'trash' ? 'Class moved to Trash.' : phase === 'archive' ? 'Class archived.' : phase === 'restore' ? 'Class restored.' :
      phase === 'edit' ? 'Class updated.' : 'Class order updated.'));
    window.dispatchEvent(new Event('visionary:classroom-changed'));
  }
  const pending = list.pending ?? [];
  const [approved, setApproved] = useState(() => new Set());
  const seenPending = useRef(new Set());
  async function enter(event) {
    event.preventDefault();
    if (teacher ? !name.trim() : code.length !== 8) return;
    const values = teacher ? { name: name.trim(), subject: subject.trim() } : { code };
    await action.run(JSON.stringify(values), async commandId => {
      const receipt = await (teacher ? client.create({ ...values, device: classroomDeviceKind(), commandId })
        : client.join({ ...values, device: classroomDeviceKind(), commandId }));
      if (!teacher && receipt.state === 'pending') {
        setCode('');
        setNotice(t('Request sent'));
        window.dispatchEvent(new Event('visionary:classroom-changed'));
        return;
      }
      const record = await client.detail(receipt.id);
      navigate(classroomLink(record.classroom.classId, teacher ? { tab: 'overview' } : {}));
    });
  }
  const extra = additional?.items ?? [];
  const rows = [...list.items, ...extra];
  const after = additional ? additional.nextAfter : list.nextAfter;
  /* Keep a short confirmation on the class that just moved out of the
     pending list. It is presentation only; the server remains the authority. */
  useEffect(() => {
    const waiting = new Set(pending.map(row => row.classId));
    const joined = new Set(rows.map(row => row.classId));
    const approvedNow = [...seenPending.current].filter(id => joined.has(id) && !waiting.has(id));
    if (approvedNow.length > 0) {
      setApproved(previous => {
        if (approvedNow.every(id => previous.has(id))) return previous;
        const next = new Set(previous);
        for (const id of approvedNow) next.add(id);
        return next;
      });
    }
    /* Keep waiting on a request that moved out of pending but has not reached
       this page of the active list yet. */
    for (const id of seenPending.current) {
      if (!joined.has(id) && !waiting.has(id)) waiting.add(id);
    }
    seenPending.current = waiting;
  }, [pending, rows]);
  async function loadMore() {
    await action.run('list:' + after, async () => {
      const next = await client.list(after);
      setAdditional({ ...next, items: [...extra, ...next.items] });
    });
  }
  if (prepare) return <TeacherPreparation scope={scope} classes={list} client={client} t={t} locale={locale} />;
  if (teacher && (view === 'calendar' || view === 'review')) return <TeachingDesk {...{ view, scope, client, t }} />;
  const directory = <div className="v-class-directory-list">
    {rows.length > 0 && <ul className={teacher ? "v-class-tasks" : "v-classroom-grid"} aria-label={t('Your classes')}>
      {rows.map((row, index) => <ClassroomCard key={row.classId} row={row} t={t} locale={locale} teacher={teacher}
        controls={teacher && list.classManagement && <ClassActions row={row} t={t} client={client} first={index === 0}
          last={index === rows.length - 1 && !after} onChange={changed} />} />)}
    </ul>}
    {after && <ProductAction busy={action.busy} onClick={loadMore}>{t('Load more classes')}</ProductAction>}
  </div>;
  const archives = archiveAllowed && <div className="v-classroom-actions v-class-archives">
    <Link className="v-action-link" to={earlierClassroomStudyLink()}>{deviceTransferCopy(locale, 'Earlier private study')}</Link>
    <Link className="v-action-link" to={earlierClassroomSubmissionLink()}>{deviceTransferCopy(locale, 'Earlier classroom submissions')}</Link>
  </div>;
  return <>
    {!teacher && <header className={scope.role === 'student' ? 'v-class-index-heading' : 'v-classroom-actions v-classroom-between v-classroom-head'}>
      <div className="v-classroom-head-copy">
        <h1 className="v-title">{scope.role === 'student' ? t('Classes') : t('Your classes')}</h1>
        {scope.role !== 'student' && <p className="v-muted">{t('Assignments, feedback, and class updates in one place')}</p>}
      </div>
      {scope.role !== 'student' && archives}
    </header>}

    {scope.role === 'student' ? <StudentClassDirectory more={Boolean(after)} {...{ rows, pending, approved, scope, client, t, locale, selectedClass }}>
      {after && <ProductAction busy={action.busy} onClick={loadMore}>{t('Load more classes')}</ProductAction>}
      {actionMessage(action, t)}
    </StudentClassDirectory> : <div className={teacher ? "v-class-memberships" : "v-class-directory"} data-populated={Boolean(rows.length)}>
      {!teacher && directory}
    <TeachingComposer enabled={teacher} id="new-class" label={t('Create class')} populated={rows.length > 0} busy={action.busy} t={t}
      heading={<h1 className="v-title">{t('Your classes')}</h1>}>
    <form className={teacher ? "v-class-create" : "v-card v-classroom-card v-classroom-entry"} onSubmit={enter}>
      {teacher ? <ClassCreationPreview name={name} subject={subject} t={t} /> : <div className="v-classroom-entry-head">
        <h2><span className="v-classroom-entry-title">{t('Join a class')}</span></h2>
        <p className="v-muted">{t('Enter the class code from your teacher.')}</p>
      </div>}
      <div className={teacher ? "v-class-compose" : "v-classroom-entry-fields"}>
        {teacher ? <div className="v-classroom-fields">
          <label>{t('Class name')}<input className="v-field" disabled={action.readOnly || action.busy} required maxLength={100} value={name}
            onChange={event => setName(event.target.value)} /></label>
          <label>{t('Subject (optional)')}<input className="v-field" disabled={action.readOnly || action.busy} maxLength={100} value={subject}
            onChange={event => setSubject(event.target.value)} /></label>
        </div> : <label>{t('Join code')}<input className="v-field" disabled={action.readOnly || action.busy} required autoCapitalize="none" autoComplete="off"
          inputMode="numeric" pattern="[0-9]*" maxLength={8} value={code}
          onChange={event => setCode(joinCode(event.target.value))}
          onPaste={event => {
            const text = event.clipboardData?.getData('text');
            if (!text) return;
            event.preventDefault();
            setCode(joinCode(text));
          }} /></label>}
        <ProductAction variant="primary" type="submit" disabled={action.readOnly || (teacher ? !name.trim() : code.length !== 8)} busy={action.busy}>
          {t(teacher ? 'Create class' : 'Join class')}
        </ProductAction>
      </div>
      {!teacher && actionMessage(action, t)}
    </form>
    </TeachingComposer>
    {teacher && actionMessage(action, t)}
    {notice && <p className="v-muted" role="status">{notice}</p>}
    {!teacher && pending.length > 0 && <PendingClasses rows={pending} t={t} />}
    {teacher && <TeachingSections t={t} />}
    {teacher && (rows.length === 1 && !after ? <div className="desk-single">
      {directory}
      <ClassDeadlines {...{ scope, client, t }} room={rows[0]} />
    </div> : directory)}
    {teacher && list.classManagement && <><ArchivedClasses client={client} t={t} onChange={changed} />
      <ArchivedClasses trash client={client} t={t} onChange={changed} /></>}
    </div>}
    {scope.role === 'student' && archives}
  </>;
}

function ClassroomCard({ row, selected, t, locale, teacher = false, approved = false, controls }) {
  const labelId = 'selected-label-' + row.classId;
  const created = teacher && row.createdAt
    ? new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }).format(new Date(row.createdAt)) : null;
  if (teacher) return <li className="managed-class">
    <Link to={classroomLink(row.classId, { tab: 'overview' })} className="v-class-task banner-link">
      <ClassBanner room={row} />
      <span className="v-class-task-copy">
        <strong dir="auto">{row.name.replaceAll(' · ', '\u00a0· ')}</strong>
        <span className="v-class-task-info">
          {row.subject && row.subject !== row.name && <bdi>{row.subject}</bdi>}
          {created && <time dateTime={row.createdAt}>{t('Created {date}', { date: created })}</time>}
        </span>
      </span>
    </Link>
    <div className="desk-class-links">
      {[['assignments', 'Assignments'], ['review', 'Submissions']].map(([tab, label]) =>
        <Link key={tab} to={classroomLink(row.classId, { tab })}>{t(label)}<span className="sr-only"> · {row.name}</span></Link>)}
      {controls}
    </div>
  </li>;
  return <li>
    <Link to={classroomLink(row.classId)} id={'class-choice-' + row.classId} className="v-classroom-class-card"
      aria-current={selected ? 'true' : undefined} aria-describedby={selected ? labelId : undefined}>
      <span className="v-classroom-emblem" aria-hidden="true">{(Array.from((row.subject || row.name).trim())[0] || '').toUpperCase()}</span>
      <span className="v-classroom-class-copy">
        <span className="v-classroom-class-name">{row.name}</span>
        {row.subject && <span className="v-classroom-class-subject">{row.subject}</span>}
        {approved && <span className="v-classroom-approved" data-type="label">
          <CircleCheck size={14} aria-hidden="true" />{t('Approved')}
        </span>}
        {selected && <span id={labelId} className="v-selected-class-label" data-type="label">
          <CircleCheck size={16} aria-hidden="true" />{t('Selected class')}
        </span>}
      </span>
      <ChevronRight className="v-classroom-class-chevron" aria-hidden="true" />
    </Link>
  </li>;
}

function PendingClasses({ rows, t }) {
  return <section className="v-class-waiting" aria-labelledby="v-pending-classes-title" aria-live="polite">
    <h2 id="v-pending-classes-title" data-type="section">{t('Pending classes')}</h2>
    <ul className="v-class-tasks">
      {rows.map(row => <li key={row.classId}>
        <div className="v-class-task-copy">
          <strong dir="auto">{row.name.replaceAll(' · ', '\u00a0· ')}</strong>
          {row.subject && row.subject !== row.name && <span className="v-muted" dir="auto">{row.subject}</span>}
          <span className="v-class-person v-muted">
            <span className="v-classroom-avatar v-classroom-avatar-xs" aria-hidden="true">
              <AvatarFace name={row.teacherName} photo={row.teacherPhoto} />
            </span>
            <span><span className="sr-only">{t('Teacher')} </span><bdi>{row.teacherName}</bdi></span>
          </span>
          <span className="v-class-wait"><Clock size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            {t('Waiting for approval')}
          </span>
        </div>
      </li>)}
    </ul>
  </section>;
}

function responseStatus(item) {
  if (item.lifecycle?.state === 'closed') return 'Closed';
  if (item.lifecycle?.state === 'archived') return 'Archived';
  return null;
}

function AssignmentRow({ item, classroom, showClass = false, publishedByMe = false, overview = false, t, locale }) {
  const scheduled = publishedByMe && item.version &&
    (item.lifecycle ? !item.lifecycle.released : item.releaseAt && Date.parse(item.releaseAt) > Date.now());
  const status = responseStatus(item);
  return <li>
    <Link className="v-class-task v-classroom-assignment-link"
      to={classroomLink(classroom.classId, { tab: overview ? 'overview' : null, assignment: item.assignmentId, submission: item.submissionId })}>
      {publishedByMe ? <span className="v-class-row-mark" data-draft={!item.version || item.draftChanged} aria-hidden="true">
        {!item.version || item.draftChanged ? <NotebookPen size={20} strokeWidth={1.75} /> : <ClipboardCheck size={20} strokeWidth={1.75} />}
      </span> : <SubjectGlyph subject={classroom.subject || classroom.name} />}
      <span className="v-class-task-copy">
        <strong dir="auto">{item.title}</strong>
        {showClass && <span dir="auto" className="v-muted">{classroom.name}</span>}
        <span className="v-class-task-info">
          {publishedByMe ? <>
            <span>{status ? t(status) : scheduled ? t('Scheduled') : item.version ? t('Published version {number}', { number: item.version }) : t('Unpublished draft')}</span>
            {item.version && item.draftChanged && <span>{t('Unpublished changes')}</span>}
          </> : <span>{t(item.workMark === 'excused' ? 'Excused' : item.workMark === 'missing' ? 'Missing' : learnerClassworkStateName[item.state] ?? 'Not started')}</span>}
          {item.topic && <span dir="auto">{item.topic}</span>}
          {!publishedByMe && item.dueDate && <AssignmentDueDate dueTime={item.dueTime} dueDate={item.dueDate} locale={locale} t={t} />}
        </span>
      </span>
      {publishedByMe && item.dueDate && <AssignmentDueDate dueTime={item.dueTime} dueDate={item.dueDate} locale={locale} t={t} />}
      <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
    </Link>
    {overview && item.version != null && <Link className="v-action-link teaching-check"
      to={classroomLink(classroom.classId, { tab: 'review', filterAssignment: item.assignmentId })}>
      {t('Review submissions')}<span className="sr-only"> · {item.title}</span>
    </Link>}
  </li>;
}

// Only the learner's confirmed memberships may be read. Each detail can
// independently fail or have more pages. Never turn that into "all caught up".
function DueClasswork({ rows, more, scope, client, t, locale }) {
  const [expanded, setExpanded] = useState(false);
  const reads = useQueries({ queries: rows.map(({ classId }) => ({
    queryKey: ['account', scope.personId, 'class-deadlines', scope.workspaceId, scope.role, classId],
    queryFn: ({ signal }) => client.detail(classId, null, signal),
    retry: false, gcTime: 0, refetchOnReconnect: 'always',
  })) });
  const paused = reads.some(read => read.isPaused);
  const pending = reads.some(read => read.isPending);
  const failed = reads.find(read => read.isError);
  const retry = reads.filter(read => read.isError && !unavailable(read.error));
  const partial = more || reads.some(read => read.data?.nextAfter);
  const tasks = pending && !paused ? [] : reads.flatMap((read, index) => read.isError || read.isPaused ? [] :
    (read.data?.assignments ?? []).filter(item => item.dueDate && activeClasswork(item))
      .map(item => ({ ...item, classroom: rows[index] })));
  sortByDeadline(tasks);
  const notice = paused ? 'Reconnect to check classwork.' : failed ? "Classwork couldn't be checked. Open the class to try again."
    : pending ? 'Checking classwork…' : partial ? 'Open each class to check for more work.'
      : tasks.length ? null : 'No upcoming deadlines.';
  // Keep the agenda column while settling, even when there are no deadlines.
  // Removing it moves the class links while a learner is activating one.
  return <section className="v-class-agenda" aria-labelledby="v-deadline-title">
    <h2 id="v-deadline-title" data-type="section">{t('Due next')}</h2>
    {tasks.length > 0 && <ul className="v-class-tasks" id="v-deadline-list">
      {(expanded ? tasks : tasks.slice(0, 3)).map(item => <AssignmentRow key={item.assignmentId}
        item={item} classroom={item.classroom} showClass t={t} locale={locale} />)}
    </ul>}
    {tasks.length > 3 && <ProductAction variant="quiet" aria-expanded={expanded} aria-controls="v-deadline-list"
      onClick={() => setExpanded(current => !current)}>
      {t(expanded ? 'Show fewer assignments' : 'Show all {number} assignments', { number: tasks.length })}
      <ChevronDown size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
    </ProductAction>}
    {notice && <div className="v-class-read-state">
      <p className="v-muted" role="status">{t(notice)}</p>
      <RequestReference id={failed?.error?.requestId} locale={locale} />
      {retry.length > 0 && !paused && <RetryRead busy={retry.some(read => read.isFetching)}
        error={{ retryAt: Math.max(...retry.map(read => read.error?.retryAt || 0)) }} locale={locale}
        onRetry={() => retry.forEach(read => read.refetch())} label={t('Retry')} />}
    </div>}
  </section>;
}

function StudentClassDirectory({ more, rows, pending, approved, scope, selectedClass, client, t, locale, children }) {
  const location = useLocation();
  const listed = rows.find(row => row.classId === selectedClass);
  // A new membership can sort beyond the current page. Resolve that class with
  // the learner's own session before displaying it alongside the paged rows.
  const detail = useQuery({
    queryKey: ['account', scope.personId, 'selected-class', scope.workspaceId, selectedClass],
    queryFn: ({ signal }) => client.detail(selectedClass, null, signal),
    enabled: Boolean(selectedClass && !listed), retry: false, gcTime: 0,
  });
  const selected = listed ?? (!detail.isError && !detail.isPaused ? detail.data?.classroom : null);
  const items = selected ? [selected, ...rows.filter(row => row.classId !== selected.classId)] : rows;
  const selectedId = selected?.classId;
  useEffect(() => {
    if (!selectedId) return;
    const frame = requestAnimationFrame(() => {
      if (!document.querySelector('[role="dialog"][data-state="open"]')) document.getElementById('class-choice-' + selectedId)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, location.key]);

  return <div className="v-class-directory-content">
    {selectedClass && !selected && (detail.isError || detail.isPaused
      ? <ReadRecovery error={detail.error} offline={detail.isPaused} blocked={unavailable(detail.error)} item
        title={t(unavailable(detail.error) ? 'This classroom is unavailable.' : 'The classroom could not be loaded.')}
        alternative={{ to: '/dashboard/classes', label: t('Back to classes') }}
        busy={detail.isFetching} onRetry={() => detail.refetch()} retryLabel={t('Retry')} />
      : <WorkspaceSkeleton label={t('Checking your classes…')} rows={2} />)}
    {items.length > 0 && <DueClasswork rows={items} more={more} scope={scope} client={client} t={t} locale={locale} />}
    <div className="v-class-memberships">
      {items.length > 0 && <section className="v-class-index" aria-labelledby="v-my-classrooms">
        <h2 id="v-my-classrooms" data-type="section">{t('Active classes')}</h2>
        <ul className="v-class-tasks" aria-label={t('Your classes')}>
          {items.map(row => {
            const current = row.classId === selectedId;
            return <li key={row.classId}>
              <Link to={classroomLink(row.classId)} id={'class-choice-' + row.classId}
                className="v-class-task v-class-link" aria-current={current ? 'true' : undefined}>
                <ClassBanner room={row} />
                <span className="v-class-task-copy">
                  <strong dir="auto">{row.name.replaceAll(' · ', '\u00a0· ')}</strong>
                  {row.subject && row.subject !== row.name && <span dir="auto" className="v-muted">{row.subject}</span>}
                  {(current || approved.has(row.classId)) && <span className="v-class-confirm">
                    <CircleCheck size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                    {current ? t('Selected class') : t('Approved')}
                  </span>}
                </span>
                <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              </Link>
            </li>;
          })}
        </ul>
      </section>}
      {children}
      {pending.length > 0 && <PendingClasses rows={pending} t={t} />}
      {!items.length && !pending.length && !selectedClass && <ProductState artwork={<EmptyArtwork kind="students" />}
        title={t('Join your first class')} description={t('Enter the 8-digit code from your teacher.')}
        actions={<WorkspaceInvite scope={scope} directory />} />}
    </div>
  </div>;
}

function NewAssignment({ classId, client, t, populated, overview = false }) {
  const navigate = useNavigate();
  const { state, hash, pathname, search } = useLocation();
  const followUp = overview && state?.followUp === true && hash === '#new-assignment';
  function endFollowUp() {
    if (!followUp) return;
    const next = { ...state };
    delete next.followUp;
    navigate({ pathname, search, hash: '' }, { replace: true, state: next, preventScrollReset: true });
  }
  const [title, setTitle] = useState('');
  const action = useClassroomCommand();
  function create(event) {
    event.preventDefault();
    if (!title.trim()) return;
    void action.run(title, async commandId => {
      const receipt = await client.createAssignment(classId, { title, instructions: '', maxPoints: 10, commandId });
      const assignment = await client.assignment(receipt.id);
      if (assignment.classroom.classId !== classId || assignment.draft.revision !== receipt.revision) throw Error();
      navigate(classroomLink(classId, { assignment: receipt.id, tab: overview ? 'overview' : null }));
    });
  }
  return <TeachingComposer id="new-assignment" label={t('New assignment')} populated={populated} busy={action.busy} t={t} onClose={endFollowUp}>
  <form className="v-class-create" onSubmit={create}>
    <div className="v-class-summary">
      <h2>{t(followUp ? 'New follow-up' : 'New assignment')}</h2>
      {followUp ? <p className="v-muted">{t('Start a new draft for this class. Check who will receive it before publishing.')}</p>
        : !populated && <p className="v-muted">{t('Start with a title. Students see the assignment only after you publish it.')}</p>}
    </div>
    <div className="v-class-compose">
      <label>{t('Assignment title')}<input className="v-field" disabled={action.readOnly || action.busy} required maxLength={180} value={title}
        onChange={event => setTitle(event.target.value)} /></label>
      <ProductAction variant="primary" type="submit" disabled={action.readOnly || !title.trim()} busy={action.busy}>{t('Create assignment draft')}</ProductAction>
    </div>
    {actionMessage(action, t)}
  </form>
  </TeachingComposer>;
}

function TeacherHeading({classroom,back,backLabel,refresh,children,t,learnerCount,switcher,studio}) {
  const {hash}=useLocation();
  const [options,setOptions]=useState(hash==='#class-code');
  useEffect(()=>{if (hash==='#class-code') setOptions(true);},[hash]);
  const students=studio.data?.students;
  const connected=students?.filter(student=>student.online).length;
  const count=students?.length??learnerCount;
  return <div className="v-class-overview cs-heading">
    <header className="cs-title">
      <Link className="cs-back" aria-label={t(backLabel)} title={t(backLabel)} to={back}><ChevronLeft size={24}/></Link>
      <span className="cs-subject" aria-hidden="true"><ClassBanner room={classroom}/></span>
      <div className="cs-name">
        <h1 dir="auto" className="v-title">{classroom.name}</h1>
        <p>{classroom.subject && <><bdi>{classroom.subject}</bdi> · </>}
          {t(count===1?'{number} student':'{number} students',{number:count})}
          {connected>0 && <span> · {connected} {t('connected')}</span>}
        </p>
      </div>
      <ClassSessionButton studio={studio} t={t}/>
      <button type="button" className="cs-more" aria-haspopup="dialog" aria-label={t('Class options')}
        title={t('Class options')} onClick={()=>setOptions(true)}><Ellipsis size={23}/></button>
    </header>
    {options && <Sheet title={t('Class options')} t={t} onClose={()=>setOptions(false)}>
      <div className="cs-settings">
        {switcher}
        <button type="button" onClick={()=>{setOptions(false);refresh();}}>
          <RefreshCw size={17}/>{t('Refresh classroom')}
        </button>
      </div>
    </Sheet>}
    {children}
  </div>;
}

function ClassHeading({ title, compact, classroom, back, backLabel, refresh, children, t, learnerCount, switcher,studio }) {
  if (studio && !title) return <TeacherHeading key={classroom.classId}
    {...{classroom,back,backLabel,refresh,children,t,learnerCount,switcher,studio}}/>;
  return <div className="v-class-overview">
    <div className="v-class-tools">
      <Link className="v-action-link" to={back}>
        <ArrowLeft size={17} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
        <span>{t(backLabel)}</span>
      </Link>
      {!title && learnerCount != null && switcher}
      <ProductAction variant="quiet" aria-label={t('Refresh classroom')} title={t('Refresh classroom')} onClick={refresh}>
        <RefreshCw size={17} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
      </ProductAction>
    </div>
    <header className={compact ? 'class-context-heading' : 'v-class-summary'}>
      {compact ? <span className="class-context-art" aria-hidden="true"><ClassBanner room={classroom} /></span>
        : !title && <ClassBanner room={classroom} />}
      {title && <p dir="auto" className="v-muted class-work-origin">{classroom.name}</p>}
      <h1 dir="auto" className="v-title">{title || classroom.name.replaceAll(' · ', '\u00a0· ')}</h1>
      {!title && learnerCount != null && <div className="v-class-context">
        <p className="v-class-byline v-muted">
          {classroom.subject && <><bdi>{classroom.subject}</bdi><span aria-hidden="true">·</span></>}
          <span>{t(learnerCount === 1 ? '{number} student' : '{number} students', { number: learnerCount })}</span>
        </p>
      </div>}
      {!title && learnerCount == null && (classroom.subject || classroom.teacherName) && <p className="v-class-byline v-muted">
        {classroom.subject && <bdi>{classroom.subject}</bdi>}
        {classroom.subject && classroom.teacherName && <span aria-hidden="true">·</span>}
        {classroom.teacherName && <span className="v-class-person">
          {classroom.teacherPhoto && <span className="v-classroom-avatar v-classroom-avatar-xs" aria-hidden="true">
            <AvatarFace name={classroom.teacherName} photo={classroom.teacherPhoto} />
          </span>}
          <span><span className="sr-only">{t('Teacher')} </span><bdi>{classroom.teacherName}</bdi></span>
        </span>}
      </p>}
    </header>
    {children}
  </div>;
}

function ClassroomRoom({ studio, scope, liveClient, student, listLink, view, selection, client, locale, t, reload, onStep, onAccessDenied }) {
  const hostedWorktree = useHostedWorktree();
  const queries = useQueryClient();
  const { classroom, role } = view.detail;
  const classId = classroom.classId;
  const teacher = role === 'teacher';
  const open = useNavigate();
  const tab = teacher || selection.tab === 'library' ? selection.tab : 'assignments';
  const panels = teacher ? ['overview', 'assignments', 'review', 'gradebook', 'roster', 'library'] : ['assignments', 'library'];
  const label = { overview: 'Overview', assignments: 'Assignments', review: 'Submissions', roster: 'Students', gradebook: 'Gradebook', library: 'Library' };
  const returnLabel = { overview: 'Back to overview', gradebook: 'Back to gradebook', library: 'Back to class library', review: 'Back to submissions' }[tab] ?? 'Back to assignments';
  const onOpenWork = stored => open(classroomLink(classId, { tab, assignment: stored.assignment.assignmentId,
    submission: stored.submission.submissionId, step: stored.draft?.step }));
  const reviewFilters = selection.reviewFilters;
  const returnTo = classroomLink(classId, { tab, ...gradebookParams(tab === 'gradebook' ? selection.gradebookFilters : null),
    ...reviewParams(reviewFilters) });
  const submission = view.submission && <div className="v-classroom-card">
    {!student && !teacher && <ProductAction to={returnTo}>{t(returnLabel)}</ProductAction>}
    <ClassroomSubmissionPanel student={student} key={view.submission.submission.submissionId}
      view={view.submission} client={client} locale={locale} t={t} reload={reload} onStep={onStep} onAccessDenied={onAccessDenied} />
  </div>;
  const workTitle = view.assignment?.published?.title || view.assignment?.draft?.title ||
    ((student || teacher) && (view.study?.title || view.submission?.assignment.title)) || null;
  const studyReturn = student && view.study && classroomLink(classId, {
    assignment: view.study.assignmentId, submission: view.study.submissionId, step: view.submission.draft?.step,
  });
  const panelLink = item => <Link key={item} to={classroomLink(classId, { tab: item })}
    className={student || teacher ? undefined : 'v-classroom-tab'} aria-current={tab === item ? 'page' : undefined}>{t(label[item])}</Link>;
  const tabs = <nav className={student || teacher ? 'v-class-sections' : 'v-classroom-tabs'} aria-label={t('Classroom sections')}>
    {panels.map(panelLink)}
    {teacher && <details className="teaching-sections" key={tab} onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary').focus();
    }}>
      <summary>{panels.indexOf(tab) > 1 ? t(label[tab]) : workspaceText(locale, 'more')}
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div>{panels.slice(2).map(panelLink)}</div>
    </details>}
  </nav>;
  const alternatives = teacher && !workTitle ? view.classOptions.filter(item => item.classId !== classId) : [];
  const switcher = alternatives.length > 0 && <details className="v-class-choices">
    <summary><ArrowLeftRight size={17} aria-hidden="true"/>{t('Switch class')}<ChevronDown size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" /></summary>
    <nav aria-label={t('Switch class')}>
      {alternatives.map(item => <Link className="v-action-link" key={item.classId}
        to={classroomLink(item.classId, { tab, ...reviewParams({ reviewed: reviewFilters?.reviewed }) })}><bdi>{item.name}</bdi></Link>)}
    </nav>
  </details>;
  return <>
    {student || teacher ? <ClassHeading studio={teacher?studio:null} compact={!!workTitle || teacher} title={workTitle} classroom={classroom} t={t} refresh={() => {
      reload();
      if (teacher && !workTitle && (tab === 'roster' || tab === 'overview')) refreshJoinRequests(queries, scope, classId);
    }}
      learnerCount={teacher ? view.detail.learnerCount : null} switcher={teacher && <>
        {tab!=='roster' && <><WorkspaceInvite scope={scope} directory />
          <ClassCodePanel classroom={classroom} client={client} reload={reload} t={t} /></>}
        <ClassCoverEditor key={classId} classroom={classroom} client={client} reload={reload} t={t} />
        {switcher}
      </>}
      back={studyReturn || (workTitle ? returnTo : listLink)}
      backLabel={studyReturn ? 'Back to classwork' : workTitle ? returnLabel : 'Back to classes'}>
      {!hostedWorktree && !classroom.archived && (teacher || student)
        ? <ClassroomLive3d key={classId} liveClient={liveClient} teacher={teacher} classroom={classroom} locale={locale}>
          {!workTitle && tabs}
        </ClassroomLive3d> : !workTitle && tabs}
    </ClassHeading> : <>
    <div className="v-classroom-actions v-classroom-utility"><Link className="v-action-link" to={listLink}><ArrowLeft size={16} aria-hidden="true" /><span>{t('Back to classes')}</span></Link>
      <ProductAction variant="quiet" onClick={reload}><RefreshCw size={16} aria-hidden="true" />{t('Refresh classroom')}</ProductAction></div>
    {workTitle ? <header className="v-classroom-work-head">
      <Link className="v-classroom-eyebrow" to={classroomLink(classId, { tab })}>{classroom.name}</Link>
      <h1 className="v-title">{workTitle}</h1>
    </header> : <header className="v-classroom-actions v-classroom-between v-classroom-hero">
      <div className="v-classroom-hero-main">
        <span className="v-classroom-emblem v-classroom-emblem-lg" aria-hidden="true">{(classroom.subject || classroom.name).trim().slice(0, 1).toUpperCase()}</span>
        <div className="v-classroom-hero-copy">
          <h1 className="v-title">{classroom.name}</h1>
          <div className="v-classroom-meta">
            {classroom.subject && <span className="v-classroom-chip">{classroom.subject}</span>}
            <span className="v-classroom-chip">{t(view.detail.assignments.length === 1 ? '{number} assignment' : '{number} assignments', { number: view.detail.assignments.length })}</span>
          </div>
          {classroom.teacherName && <div className="v-classroom-teacher">
            <span className="v-classroom-teacher-avatar" aria-hidden="true"
              style={{ '--v-avatar-hue': classroomAvatarHue(classroom.teacherName) }}>
              <AvatarFace name={classroom.teacherName} photo={classroom.teacherPhoto} />
            </span>
            <span className="v-classroom-teacher-copy">
              <span className="v-classroom-teacher-name">{classroom.teacherName}</span>
              <span className="v-classroom-teacher-role">{t('Teacher')}</span>
            </span>
            <span className="v-classroom-teacher-device">
              <span className="v-classroom-device-badge" aria-hidden="true"><DeviceIcon device={classroom.teacherDevice} /></span>
              <span className="sr-only">{t('Device')}</span>
              <span>{t(classroomDeviceName(classroom.teacherDevice))}</span>
            </span>
          </div>}
        </div>
      </div>
    </header>}
    {tabs}
    </>}
    {(student || teacher) && !classroom.archived && <ClassStudio key={classId} {...{studio,teacher,scope,client,classId,t,reload}}
      assignments={view.detail.assignments} work={Boolean(workTitle)} overview={!workTitle && tab==='overview'} roster={!workTitle && tab==='roster'} />}
    <ClassworkSurface paused={student && studio.data?.control?.paused} student={student}>
    {view.study ? <ClassroomStudyPanel student={student} key={JSON.stringify([view.study.submissionId, view.study.assignmentVersion])}
      study={view.study} submission={view.submission} client={client} t={t} /> : view.queue && !submission ? <ClassroomReviewQueue
        key={JSON.stringify([classId, reviewFilters, selection.submissionId])} queue={view.queue} detail={view.detail}
        filters={reviewFilters} client={client} locale={locale} t={t} />
      : submission || (view.assignment ? <>
      {!student && !teacher && <ProductAction className="v-classroom-back" to={classroomLink(classId, { tab })}>{t(returnLabel)}</ProductAction>}
      {teacher ? <AssignmentDraftPanel scope={scope} key={view.assignment.assignmentId} assignment={view.assignment} client={client} locale={locale} t={t} reload={reload} />
        : <PublishedClasswork student={student} key={view.assignment.assignmentId} assignment={view.assignment} client={client} locale={locale} t={t} onOpen={onOpenWork} />}
    </> : teacher && tab === 'overview' ? <TeacherClassOverview key={classId} scope={scope} detail={view.detail} client={client} locale={locale} t={t} />
      : tab === 'roster' && view.roster ? <Roster connected={Boolean(studio.data?.students)} key={classId} scope={scope} roster={view.roster} classroom={classroom} client={client} t={t} reload={reload} />
      : tab === 'gradebook' && view.gradebook ? <ClassroomGradebook scope={scope}
        key={JSON.stringify([classId, view.gradebook.filters, view.gradebook.preference.revision])}
        gradebook={view.gradebook} detail={view.detail} explicit={Boolean(selection.gradebookFilters)} client={client} t={t} locale={locale} reload={reload} />
        : tab === 'library' && view.library
          ? <ClassroomLibrary student={student} key={classId} library={view.library} classroom={classroom} client={client} t={t} />
          : <AssignmentList scope={scope} student={student} key={classId} detail={view.detail} client={client} locale={locale} t={t} />)}
    </ClassworkSurface>
  </>;
}

function ClassworkSurface({paused,student,children}) {
  // Preserve an in-progress answer while classroom work is paused.
  return student ? <div hidden={Boolean(paused)} style={{display:paused?'none':'contents'}}>{children}</div> : children;
}

function TeacherClassOverview({ scope, detail, client, locale, t }) {
  const { classroom, assignments, nextAfter } = detail;
  const { classId } = classroom;
  const requests = useInfiniteQuery(joinRequestOptions(scope, client, classId));
  const pending = pendingStudents(scope, classId, requests);
  const drafts = assignments.filter(item => item.version == null);
  const published = assignments.filter(item => item.version != null);
  const assignmentsPath = classroomLink(classId, { tab: 'assignments' });
  return <div className="cs-materials">
    {pending.length>0 && <Link className="cs-pending" to={classroomLink(classId,{tab:'roster'})}>
      {t('New join requests')} · {pending.length}{requests.hasNextPage && '+'}<ChevronRight size={16}/></Link>}
    <section className="teaching-work" aria-label={t('Class assignments')}>
      <NewAssignment classId={classId} client={client} t={t} populated overview />
      {detail.announcementsAvailable && <ClassAnnouncements compact {...{detail,client,locale,t}}/>}
      {[[published, 'Published assignments'], [drafts, 'Assignment drafts']].map(([items, title]) =>
        items.length > 0 && <section key={title}>
          <h2>{t(title)}</h2>
          <ul className="v-class-tasks">
            {items.slice(0, 3).map(item => <AssignmentRow key={item.assignmentId}
              publishedByMe overview {...{ item, classroom, t, locale }} />)}
          </ul>
        </section>)}
      {(nextAfter || drafts.length > 3 || published.length > 3) &&
        <Link to={assignmentsPath} className="v-action-link">{t('All assignments')}<ChevronRight size={16} aria-hidden="true" /></Link>}
    </section>
    <div className="cs-dates">
      <ClassDeadlines compact {...{ scope, client, t, detail }} room={classroom} />
    </div>
  </div>;
}

function AssignmentList({ scope, student, detail, client, locale, t }) {
  const { classroom, role } = detail;
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState('');
  const { items, after, action, more } = useClassroomPages(detail, classroom.classId, client, 'assignments');
  const searching = role === 'teacher' && Boolean(query.trim() || topic);
  const rest = useQuery({
    queryKey: ['account', scope.personId, 'assignment-search', scope.workspaceId, classroom.classId, after],
    enabled: searching && Boolean(after),
    queryFn: ({ signal }) => collect(signal, cursor => client.detail(classroom.classId, cursor, signal), 'assignments', after),
    gcTime: 0, retry: false,
  });
  if (role === 'teacher') {
    const all = searching && after && rest.data && !rest.isError
      ? [...new Map([...items, ...rest.data].map(item => [item.assignmentId, item])).values()] : items;
    const topics = [...new Set(all.map(item => item.topic).filter(Boolean))];
    const visible = filterAssignments(all, query, topic, locale);
    return <>
      <NewAssignment classId={classroom.classId} client={client} t={t} populated={items.length > 0} />
      <section className="v-class-worklist" aria-label={t('Assignments')}>
        {(items.length > 1 || after || query || topic) && <div className="desk-controls">
          <SearchField label={t('Search assignments')} value={query} onValueChange={setQuery}
            clearLabel={t('Clear search')} />
          {(topics.length > 0 || topic) && <select className="v-field" value={topic} aria-label={t('All topics')}
            onChange={event => setTopic(event.target.value)}>
            <option value="">{t('All topics')}</option>
            {topics.map(name => <option key={name} value={name}>{name}</option>)}
          </select>}
        </div>}
        {visible.length ? <ul className="v-class-tasks">
          {visible.map(item => <AssignmentRow key={item.assignmentId} publishedByMe {...{ item, classroom, t, locale }} />)}
        </ul> : searching && (!after || rest.isSuccess) && <div className="v-classroom-empty" role="status">
          <p>{t('No matching assignments.')}</p>
          <ProductAction variant="quiet" onClick={() => { setQuery(''); setTopic(''); }}>{t('Clear filters')}</ProductAction>
        </div>}
        {after && (searching ? rest.isError || rest.isPaused ? <div className="desk-read-error">
          <p role="alert">{t(rest.isPaused ? 'Reconnect to check your classes.' : 'The classroom could not be loaded.')}</p>
          <ProductAction onClick={() => rest.refetch()}>{t('Retry')}</ProductAction>
        </div> : rest.isPending && <p className="v-muted" role="status">{t('Searching assignments…')}</p>
          : <ProductAction busy={action.busy} onClick={more}>{t('Load more assignments')}</ProductAction>)}
        {actionMessage(action, t)}
      </section>
    </>;
  }
  if (student) {
    // Calendar dates sort as ISO strings. Preserve the server order for ties.
    const groups = { 'To do': [], Submitted: [], Closed: [], Archived: [] };
    for (const item of items) {
      const submitted = item.state === 'submitted' || item.state === 'graded';
      groups[responseStatus(item) ?? (submitted ? 'Submitted' : 'To do')].push(item);
    }
    sortByDeadline(groups['To do']);
    return <section className="v-class-worklist" aria-label={t('Assignments')}>
      {detail.announcementsAvailable && <ClassAnnouncements {...{ detail, client, locale, t }} />}
      {Object.entries(groups).map(([label, group]) => group.length > 0 && <div className="v-class-group" key={label}>
        <h2 className={label === 'To do' && group.length === items.length ? 'sr-only' : undefined} data-type="section">
          {t(label)}
        </h2>
        <ul className="v-class-tasks">
          {group.map(item => <AssignmentRow key={item.assignmentId} {...{ item, classroom, locale, t }} />)}
        </ul>
      </div>)}
      {!items.length && !after && <ProductState artwork={<EmptyArtwork kind="assignments" />}
        title={t('No assignments yet')} description={t('When your teacher posts work, it appears here.')} />}
      {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more assignments')}</ProductAction>}
      {actionMessage(action, t)}
    </section>;
  }
  return <>
    <section className="v-card v-classroom-card v-classroom-panel" aria-label={t('Assignments')}>
      <div className="v-classroom-panel-head">
        <h2>{t('Assignments')}</h2>
        {items.length > 0 && <span className="v-classroom-count" aria-hidden="true">{items.length}</span>}
      </div>
      {items.length ? <ul className="v-classroom-list">
        {items.map(item => <li key={item.assignmentId} className="v-classroom-assignment">
          <Link to={classroomLink(classroom.classId, { assignment: item.assignmentId, submission: item.submissionId })}
            className="v-classroom-assignment-title v-classroom-assignment-link">{item.title}
            <ChevronRight size={18} aria-hidden="true" /></Link>
          <div className="v-classroom-actions v-classroom-assignment-meta">
            <span className={`v-classroom-state ${item.version ? (item.draftChanged ? 'is-draft' : 'is-published') : 'is-draft'}`}>
              {responseStatus(item) ? t(responseStatus(item)) : item.version ? t('Published version {number}', { number: item.version }) : t('Unpublished draft')}
            </span>
            {item.version && item.draftChanged && <span className="v-classroom-state is-draft">{t('Unpublished changes')}</span>}
            {role === 'learner' && <span className={`v-classroom-state is-${item.state ?? 'not-started'}`}>{t(learnerClassworkStateName[item.state] ?? 'Not started')}</span>}
            <AssignmentDueDate dueTime={item.dueTime} dueDate={item.dueDate} locale={locale} t={t} />
          </div>
        </li>)}
      </ul> : <div className="v-classroom-empty">
        <p className="v-muted">{t('No assignments yet.')}</p>
        {role === 'learner' && <p className="v-muted">{t('When your teacher posts work, it appears here.')}</p>}
      </div>}
      {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more assignments')}</ProductAction>}
      {actionMessage(action, t)}
    </section>
  </>;
}

function Roster({ connected, scope, roster, classroom, client, t, reload }) {
  const [removing, setRemoving] = useState(null);
  const [loaded, setAdditional] = useState(null);
  // A refreshed first page invalidates every cursor derived from the old one,
  // including a late page that was requested before the invitation changed.
  const additional = loaded?.firstPage === roster ? loaded : null;
  const action = useClassroomCommand();
  const queries = useQueryClient();
  const requests = useInfiniteQuery(joinRequestOptions(scope, client, classroom.classId));
  const pending = pendingStudents(scope, classroom.classId, requests);
  const items = [...roster.items, ...(additional?.items ?? [])];
  const after = additional ? additional.nextAfter : roster.nextAfter;
  async function revoke(enrollmentId) {
    await action.run('revoke:' + enrollmentId, async commandId => {
      const receipt = await client.revoke(classroom.classId, enrollmentId, { commandId });
      if (receipt.state !== 'revoked') throw Error();
      const current = await client.roster(classroom.classId);
      if (current.items.some(row => row.enrollmentId === enrollmentId)) throw Error();
      setRemoving(null);
      setAdditional(null);
      refreshClassMembership(scope, classroom.classId, queries);
    });
  }
  async function more() {
    await action.run('roster:' + after, async () => {
      const next = await client.roster(classroom.classId, after);
      setAdditional({ ...next, firstPage: roster, items: [...(additional?.items ?? []), ...next.items] });
    });
  }
  const classCode = <ClassCodePanel classroom={classroom} client={client} reload={reload} t={t} />;
  const directory = <ProductAction variant="quiet" to={'/dashboard/learners?class=' + classroom.classId}>{t('Student directory')}</ProductAction>;
  const approvals = <ClassJoinApproval key={classroom.classId} {...{ scope, client, requests, queries, action, t }}
    classId={classroom.classId} surface="roster" classNameLabel={classroom.name} onApproved={() => setAdditional(null)} />;
  const empty = !items.length && !after && requests.isSuccess && !requests.isPaused && !pending.length;
  return <section className="v-classroom-card v-class-register" aria-label={t('Students')}>
    <header className="v-classroom-panel-head">
      <div className="v-classroom-roster-title">
        <h2>{t(connected?'Class access':'Students')}</h2>
      </div>
      <div className="v-classroom-actions">
        {directory}
        <WorkspaceInvite scope={scope} directory />
      </div>
    </header>
    {requests.isPaused ? <p className="v-muted" role="status">{t('Reconnect to check students.')}</p>
      : requests.isError ? <ReadRecovery error={requests.error} title={t('Join requests could not be loaded.')} headingLevel={3}
        onRetry={() => requests.refetch()} busy={requests.isFetching} />
      : requests.isPending ? <WorkspaceSkeleton label={t('Loading students…')} rows={2} />
      : null}
    {approvals}
    {classCode}
    {!connected && empty && <ProductState artwork={<EmptyArtwork kind="students" />} title={t('No students yet')} />}
    {!connected && items.length > 0 && <ul className="v-classroom-roster-list" aria-label={t('Students')}>
      {items.map(row => <li key={row.enrollmentId} className="v-classroom-roster-person">
        <span className="v-classroom-roster-avatar" style={{ '--v-avatar-hue': classroomAvatarHue(row.name) }}>
          <AvatarFace name={row.name} photo={row.photo} />
          <span className="v-classroom-roster-device" title={t(classroomDeviceName(row.device))}>
            <DeviceIcon device={row.device} size={13} />
            <span className="sr-only">{t(classroomDeviceName(row.device))}</span>
          </span>
        </span>
        <div className="v-classroom-person-copy v-classroom-roster-copy">
          <p className="v-classroom-person-name">{row.name}</p>
          <p className="v-classroom-person-role">{t('Student')} · {t(classroomDeviceName(row.device))}</p>
        </div>
        {removing === row.enrollmentId ? <div className="v-classroom-actions v-classroom-roster-actions">
          <ProductAction variant="danger" disabled={action.readOnly} busy={action.busy} onClick={() => revoke(row.enrollmentId)}>{t('Confirm removal')}</ProductAction>
          <ProductAction disabled={action.busy} onClick={() => setRemoving(null)}>{t('Cancel')}</ProductAction>
        </div> : <div className="v-classroom-actions v-classroom-roster-actions">
          <ProductAction className="v-roster-review" variant="quiet" to={classroomLink(classroom.classId, { tab: 'review', learner: row.enrollmentId })}>{t('Review submissions')}</ProductAction>
          <ProductAction variant="quiet" disabled={action.readOnly} onClick={() => setRemoving(row.enrollmentId)}>{t('Remove student')}</ProductAction>
        </div>}
      </li>)}
    </ul>}
    {!connected && after && <ProductAction busy={action.busy} onClick={more}>{t('Load more students')}</ProductAction>}
    {actionMessage(action, t)}
  </section>;
}

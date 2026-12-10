import { useCallback, useEffect, useRef, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { classroomId, classroomLink, classroomRole, classroomSelection, gradebookParams, loadClassroomPage, reviewParams } from '@/services/classroomClient';
import { earlierClassroomStudyLink, earlierClassroomSubmissionLink } from '@/services/localMigrationClient';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import ClassroomStudyArchive from '@/components/dashboard/ClassroomStudyArchive';
import { classroomCopy } from '@/lib/classroomCopy';
import { WorkspaceWriteContext } from '@/lib/workspaceWrites';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import ProductAction from '@/components/ui/ProductAction';
import { AssignmentDraftPanel, ClassroomSubmissionPanel, PublishedClasswork, learnerClassworkStateName } from '@/components/dashboard/ClassroomWorkPanels';
import { AssignmentDueDate } from '@/components/dashboard/ClassroomAssessment';
import ClassroomGradebook from '@/components/dashboard/ClassroomGradebook';
import ClassroomReviewQueue from '@/components/dashboard/ClassroomReviewQueue';
import ClassroomStudyPanel from '@/components/dashboard/ClassroomStudyPanel';
import TeacherPreparation from '@/components/dashboard/TeacherPreparation';
import { ClassroomLibrary } from '@/components/dashboard/ClassroomCurriculumLibrary';
import '@/styles/classroom.css';

const unavailable = failure => [400, 401, 403, 404, 409].includes(failure?.status);
const actionMessage = (action, t) => action.notice && <p className="v-notice" role="alert">{t(action.notice)}</p>;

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
  const { workspaceId, role, locale } = scope;
  const t = classroomCopy(locale);
  const { classId } = useParams();
  const [params] = useSearchParams();
  const selection = classroomSelection(params);
  const { tab, assignmentId, submissionId, study, studyVersion } = selection;
  const filterStatus = selection.gradebookFilters?.status;
  const filterAssignment = selection.gradebookFilters?.assignmentId ?? null;
  const reviewLearner = selection.reviewFilters?.learnerId ?? null;
  const reviewAfter = selection.reviewFilters?.after ?? null;
  const location = useLocation();
  const navigate = useNavigate();
  const { serverSession } = useAuth();
  const seed = serverSession?.path === location.pathname + location.search &&
    serverSession.classroom?.workspaceId === workspaceId ? serverSession.classroom : null;
  const key = JSON.stringify([classId, tab, assignmentId, submissionId, study, studyVersion, filterStatus, filterAssignment, reviewLearner, reviewAfter]);
  const [state, setState] = useState({ key, ...seed, connectionVersion: 0 });
  const [refresh, setRefresh] = useState(0);
  const [connection, setConnection] = useState({ online: true, version: 0 });
  const { online, version: connectionVersion } = connection;
  const initial = useRef(seed?.data ? key : null);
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
    const gradebookFilters = filterStatus === undefined ? null : { status: filterStatus, assignmentId: filterAssignment };
    const reviewFilters = tab === 'review' ? { learnerId: reviewLearner, assignmentId: filterAssignment, after: reviewAfter } : null;
    loadClassroomPage(client, classId, { tab, assignmentId, submissionId, study, studyVersion, gradebookFilters, reviewFilters }, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data, connectionVersion });
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (unavailable(error)) setState({ key, unavailable: true });
      else setState(current => ({ key, retry: true, data: current.key === key ? current.data : undefined }));
    });
    return () => controller.abort();
  }, [classId, client, key, prepare, role, refresh, tab, assignmentId, submissionId, study, studyVersion, filterStatus, filterAssignment,
    reviewLearner, reviewAfter, online, connectionVersion]);
  const reload = useCallback(() => {
    setState(current => current.retry ? { ...current, retry: false } : current);
    setRefresh(value => value + 1);
  }, []);
  useEffect(() => {
    if (!submissionId || !classroomRole(role)) return;
    let timer;
    const recheck = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      timer = setTimeout(reload, 100);
    };
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
    };
  }, [reload, role, submissionId]);
  const onStep = useCallback(step => {
    if (!classId || !submissionId || params.get('step') === step) return;
    navigate(classroomLink(classId, { tab, assignment: assignmentId, submission: submissionId, step }), { replace: true });
  }, [assignmentId, classId, navigate, params, submissionId, tab]);
  const view = state.key === key ? state : null;
  const allowed = classroomRole(role) && (!prepare || role === 'teacher');
  const writeStatus = !online ? 'offline' : view?.retry ? 'retry' : view?.connectionVersion !== connectionVersion ? 'checking' : 'ready';
  return <WorkspaceWriteContext.Provider value={classId ? writeStatus : null}>
    <div className="v-page v-classroom" lang={locale}>
      {allowed && classId && view?.data && writeStatus !== 'ready' && <div className="v-notice v-classroom-card">
        <p role="status">{t(writeStatus === 'offline' ? 'You are offline. Reconnect to save classroom changes.'
          : writeStatus === 'retry' ? 'Your classroom changes are paused. Retry to check the saved work.' : 'Checking saved classroom work…')}</p>
        {writeStatus === 'retry' && <ProductAction onClick={reload}>{t('Retry')}</ProductAction>}
      </div>}
      {allowed && view?.data ? classId
        ? <ClassroomRoom view={view.data} selection={selection} client={client} locale={locale} t={t} reload={reload} onStep={onStep} />
        : <ClassroomList list={view.data.list} client={client} prepare={prepare} t={t} locale={locale} scope={scope} archiveAllowed={archiveAllowed} />
        : <section className="v-card">
          <h1 className="v-title">{t('Classroom')}</h1>
          <p role="status">{t(!allowed || view?.unavailable ? 'This classroom is unavailable.'
            : view?.retry ? 'The classroom could not be loaded.' : 'Opening classroom…')}</p>
          {view?.retry && <ProductAction disabled={!online} onClick={reload}>{t('Retry')}</ProductAction>}
          {view?.unavailable && tab === 'review' && role === 'teacher' && classroomId(classId) &&
            <ProductAction to={classroomLink(classId, { tab: 'review' })}>{t('Back to review queue')}</ProductAction>}
          {classId && <ProductAction to="/dashboard/classes">{t('Back to classes')}</ProductAction>}
        </section>}
    </div>
  </WorkspaceWriteContext.Provider>;
}

function ClassroomList({ list, client, prepare, t, locale, scope, archiveAllowed }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [code, setCode] = useState('');
  const [additional, setAdditional] = useState(null);
  const action = useClassroomCommand();
  const teacher = list.role === 'teacher';
  async function enter(event) {
    event.preventDefault();
    if (teacher ? !name.trim() : !code.trim()) return;
    const values = teacher ? { name, subject } : { code };
    await action.run(JSON.stringify(values), async commandId => {
      const receipt = await (teacher ? client.create({ ...values, commandId }) : client.join({ ...values, commandId }));
      const record = await client.detail(receipt.id);
      navigate(classroomLink(record.classroom.classId));
    });
  }
  const extra = additional?.items ?? [];
  const after = additional ? additional.nextAfter : list.nextAfter;
  async function loadMore() {
    await action.run('list:' + after, async () => {
      const next = await client.list(after);
      setAdditional({ ...next, items: [...extra, ...next.items] });
    });
  }
  return <>
    <header className="v-classroom-actions v-classroom-between">
      <h1 className="v-title">{t(prepare ? 'Prepare a lesson' : 'Your classes')}</h1>
      {archiveAllowed && <div className="v-classroom-actions">
        <ProductAction to={earlierClassroomStudyLink()}>{deviceTransferCopy(locale, 'Earlier private study')}</ProductAction>
        <ProductAction to={earlierClassroomSubmissionLink()}>{deviceTransferCopy(locale, 'Earlier classroom submissions')}</ProductAction>
      </div>}
    </header>
    {prepare && <TeacherPreparation scope={scope} classes={list} client={client} t={t} locale={locale} />}
    <form className="v-card v-classroom-card" onSubmit={enter}>
      <h2>{t(teacher ? 'Create a class' : 'Join a class')}</h2>
      {teacher ? <div className="v-classroom-fields">
        <label>{t('Class name')}<input className="v-field" required maxLength={100} value={name}
          onChange={event => setName(event.target.value)} /></label>
        <label>{t('Subject (optional)')}<input className="v-field" maxLength={100} value={subject}
          onChange={event => setSubject(event.target.value)} /></label>
      </div> : <label>{t('Join code')}<input className="v-field" required autoCapitalize="none" autoComplete="off"
        maxLength={50} value={code} onChange={event => setCode(event.target.value)} /></label>}
      <ProductAction variant="primary" type="submit" busy={action.busy}>
        {t(teacher ? 'Create class' : 'Join class')}
      </ProductAction>
      {actionMessage(action, t)}
    </form>
    {[...list.items, ...extra].length > 0 && <ul className="v-classroom-list v-card" aria-label={t('Your classes')}>
      {[...list.items, ...extra].map(row => <li key={row.classId}>
        <Link to={classroomLink(row.classId)} className="v-action-link">{row.name}</Link>
        {row.subject && <p className="v-muted">{row.subject}</p>}
      </li>)}
    </ul>}
    {after && <ProductAction busy={action.busy} onClick={loadMore}>{t('Load more classes')}</ProductAction>}
  </>;
}

function NewAssignment({ classId, client, t }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const action = useClassroomCommand();
  function create(event) {
    event.preventDefault();
    if (!title.trim()) return;
    void action.run(title, async commandId => {
      const receipt = await client.createAssignment(classId, { title, instructions: '', maxPoints: 10, commandId });
      const assignment = await client.assignment(receipt.id);
      if (assignment.classroom.classId !== classId || assignment.draft.revision !== receipt.revision) throw Error();
      navigate(classroomLink(classId, { assignment: receipt.id }));
    });
  }
  return <form className="v-card v-classroom-card" onSubmit={create}>
    <h2>{t('New assignment')}</h2>
    <label>{t('Assignment title')}<input className="v-field" required maxLength={180} value={title}
      onChange={event => setTitle(event.target.value)} /></label>
    <ProductAction variant="primary" type="submit" disabled={action.readOnly} busy={action.busy}>{t('Create assignment draft')}</ProductAction>
    {actionMessage(action, t)}
  </form>;
}

function ClassroomRoom({ view, selection, client, locale, t, reload, onStep }) {
  const { classroom, role } = view.detail;
  const classId = classroom.classId;
  const teacher = role === 'teacher';
  const open = useNavigate();
  const tab = teacher || selection.tab === 'library' ? selection.tab : 'assignments';
  const panels = teacher ? ['assignments', 'review', 'gradebook', 'roster', 'library'] : ['assignments', 'library'];
  const label = { assignments: 'Assignments', review: 'Review queue', roster: 'Roster', gradebook: 'Gradebook', library: 'Library' };
  const returnLabel = { gradebook: 'Back to gradebook', library: 'Back to class library', review: 'Back to review queue' }[tab] ?? 'Back to assignments';
  const onOpenWork = stored => open(classroomLink(classId, { tab, assignment: stored.assignment.assignmentId,
    submission: stored.submission.submissionId, step: stored.draft?.step }));
  const reviewFilters = selection.reviewFilters;
  const returnTo = classroomLink(classId, { tab, ...gradebookParams(tab === 'gradebook' ? selection.gradebookFilters : null),
    ...reviewParams(reviewFilters) });
  const submission = view.submission && <div className="v-classroom-card">
    <ProductAction to={returnTo}>{t(returnLabel)}</ProductAction>
    <ClassroomSubmissionPanel key={view.submission.submission.submissionId}
      view={view.submission} client={client} locale={locale} t={t} reload={reload} onStep={onStep} />
  </div>;
  return <>
    <div className="v-classroom-actions"><ProductAction to="/dashboard/classes">{t('Back to classes')}</ProductAction>
      <ProductAction onClick={reload}>{t('Refresh classroom')}</ProductAction></div>
    <header className="v-classroom-actions v-classroom-between">
      <div>
        <h1 className="v-title">{classroom.name}</h1>
        {classroom.subject && <p className="v-muted">{classroom.subject}</p>}
        {teacher && <Link className="v-action-link" to={classroomLink(classId, { tab: 'roster' })}>
          {t(view.detail.learnerCount === 1 ? '{number} learner' : '{number} learners', { number: view.detail.learnerCount })}
        </Link>}
      </div>
      {teacher && <details className="v-classroom-switch">
        <summary>{t('Switch class')}</summary>
        <nav aria-label={t('Switch class')}>
          <ul className="v-classroom-list">
            {view.classOptions.filter(item => item.classId !== classId).map(item => <li key={item.classId}>
              <Link className="v-action-link" to={classroomLink(item.classId, { tab })}>{item.name}</Link>
            </li>)}
            <li><Link className="v-action-link" to="/dashboard/classes">{t('All classes')}</Link></li>
          </ul>
        </nav>
      </details>}
    </header>
    <nav className="v-classroom-actions" aria-label={t('Classroom sections')}>
      {panels.map(item => <Link key={item} to={classroomLink(classId, { tab: item })}
        className="v-button" aria-current={tab === item ? 'page' : undefined}>{t(label[item])}</Link>)}
    </nav>
    {view.study ? <ClassroomStudyPanel key={JSON.stringify([view.study.submissionId, view.study.assignmentVersion])}
      study={view.study} submission={view.submission} client={client} t={t} /> : view.queue ? <ClassroomReviewQueue
        key={JSON.stringify([classId, reviewFilters, selection.submissionId])} queue={view.queue} detail={view.detail}
        selected={selection.submissionId} filters={reviewFilters} client={client} locale={locale} t={t}>{submission}</ClassroomReviewQueue>
      : submission || (view.assignment ? <>
      <ProductAction to={classroomLink(classId, { tab })}>{t(returnLabel)}</ProductAction>
      {teacher ? <AssignmentDraftPanel key={view.assignment.assignmentId} assignment={view.assignment} client={client} locale={locale} t={t} reload={reload} />
        : <PublishedClasswork key={view.assignment.assignmentId} assignment={view.assignment} client={client} locale={locale} t={t} onOpen={onOpenWork} />}
    </> : tab === 'roster' && view.roster ? <Roster key={classId} roster={view.roster} classroom={classroom} client={client} t={t} reload={reload} />
      : tab === 'gradebook' && view.gradebook ? <ClassroomGradebook
        key={JSON.stringify([classId, view.gradebook.filters, view.gradebook.preference.revision])}
        gradebook={view.gradebook} detail={view.detail} explicit={Boolean(selection.gradebookFilters)} client={client} t={t} reload={reload} />
        : tab === 'library' && view.library
          ? <ClassroomLibrary key={classId} library={view.library} classroom={classroom} client={client} t={t} />
          : <AssignmentList key={classId} detail={view.detail} client={client} locale={locale} t={t} />)}
  </>;
}

function AssignmentList({ detail, client, locale, t }) {
  const { classroom, role } = detail;
  const [additional, setAdditional] = useState(null);
  const action = useClassroomCommand();
  const items = [...detail.assignments, ...(additional?.assignments ?? [])];
  const after = additional ? additional.nextAfter : detail.nextAfter;
  async function more() {
    await action.run('assignments:' + after, async () => {
      const next = await client.detail(classroom.classId, after);
      setAdditional({ ...next, assignments: [...(additional?.assignments ?? []), ...next.assignments] });
    });
  }
  return <>
    {role === 'teacher' && <NewAssignment classId={classroom.classId} client={client} t={t} />}
    <section className="v-card v-classroom-card" aria-label={t('Assignments')}>
      <h2>{t('Assignments')}</h2>
      {items.length ? <ul className="v-classroom-list">
        {items.map(item => <li key={item.assignmentId}>
          <Link to={classroomLink(classroom.classId, { assignment: item.assignmentId, submission: item.submissionId })}
            className="v-action-link">{item.title}</Link>
          <div className="v-classroom-actions v-classroom-assignment-meta">
            <span className="v-muted">{item.version ? t('Published version {number}', { number: item.version }) : t('Unpublished draft')}
              {item.version && item.draftChanged && <> · {t('Unpublished changes')}</>}</span>
            {role === 'learner' && <span className="v-classroom-state">{t(learnerClassworkStateName[item.state] ?? 'Not started')}</span>}
            <AssignmentDueDate dueDate={item.dueDate} locale={locale} t={t} />
          </div>
        </li>)}
      </ul> : <p className="v-muted">{t('No assignments yet.')}</p>}
      {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more assignments')}</ProductAction>}
      {actionMessage(action, t)}
    </section>
  </>;
}

function Roster({ roster, classroom, client, t, reload }) {
  const [removing, setRemoving] = useState(null);
  const [additional, setAdditional] = useState(null);
  const action = useClassroomCommand();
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
      reload();
    });
  }
  async function more() {
    await action.run('roster:' + after, async () => {
      const next = await client.roster(classroom.classId, after);
      setAdditional({ ...next, items: [...(additional?.items ?? []), ...next.items] });
    });
  }
  return <section className="v-card v-classroom-card" aria-label={t('Roster')}>
    <header className="v-classroom-actions v-classroom-between">
      <h2>{t('Roster')}</h2>
      <ProductAction to={'/dashboard/learners?class=' + classroom.classId}>{t('Learner directory')}</ProductAction>
    </header>
    <p>{t('Join code')} <code className="v-classroom-code">{classroom.joinCode}</code></p>
    {items.length ? <ul className="v-classroom-list">
      {items.map(row => <li key={row.enrollmentId}>
        <p>{row.name}</p>
        {removing === row.enrollmentId ? <div className="v-classroom-actions">
          <ProductAction disabled={action.readOnly} busy={action.busy} onClick={() => revoke(row.enrollmentId)}>{t('Confirm removal')}</ProductAction>
          <ProductAction disabled={action.busy} onClick={() => setRemoving(null)}>{t('Cancel')}</ProductAction>
        </div> : <div className="v-classroom-actions">
          <ProductAction to={classroomLink(classroom.classId, { tab: 'review', learner: row.enrollmentId })}>{t('Review submissions')}</ProductAction>
          <ProductAction disabled={action.readOnly} onClick={() => setRemoving(row.enrollmentId)}>{t('Remove learner')}</ProductAction>
        </div>}
      </li>)}
    </ul> : <p className="v-muted">{t('No learners have joined.')}</p>}
    {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more learners')}</ProductAction>}
    {actionMessage(action, t)}
  </section>;
}

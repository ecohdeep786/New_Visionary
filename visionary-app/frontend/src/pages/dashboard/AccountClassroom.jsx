import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { classroomClient, classroomLink, classroomRole, classroomSelection, loadClassroomPage } from '@/services/classroomClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import ProductAction from '@/components/ui/ProductAction';
import { AssignmentDraftPanel, ClassroomSubmissionPanel, PublishedClasswork, classroomStateName } from '@/components/dashboard/ClassroomWorkPanels';
import '@/styles/classroom.css';

const unavailable = failure => [400, 401, 403, 404, 409].includes(failure?.status);
const actionMessage = (action, t) => action.notice && <p className="v-notice" role="alert">{t(action.notice)}</p>;

export default function AccountClassroom({ prepare = false }) {
  const { ctx } = useWorkspace();
  if (!ctx) return null;
  return <ClassroomPage key={JSON.stringify([ctx.personId, ctx.workspaceId])} scope={ctx} prepare={prepare} />;
}

function ClassroomPage({ scope, prepare }) {
  const { personId, workspaceId, role, locale } = scope;
  const t = classroomCopy(locale);
  const { classId } = useParams();
  const [params] = useSearchParams();
  const selection = classroomSelection(params);
  const { tab, assignmentId, submissionId } = selection;
  const location = useLocation();
  const navigate = useNavigate();
  const { serverSession } = useAuth();
  const seed = serverSession?.path === location.pathname + location.search &&
    serverSession.classroom?.workspaceId === workspaceId ? serverSession.classroom : null;
  const key = JSON.stringify([classId, tab, assignmentId, submissionId]);
  const [state, setState] = useState({ key, ...seed });
  const [refresh, setRefresh] = useState(0);
  const initial = useRef(seed?.data ? key : null);
  const active = useRef(true);
  const client = useMemo(() => classroomClient({ personId, workspaceId, role }, () => active.current,
    () => firebaseAuth.currentProfile()?.id), [personId, workspaceId, role]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!classroomRole(role) || prepare && role !== 'teacher') return;
    if (initial.current === key && refresh === 0) {
      initial.current = null;
      return;
    }
    const controller = new AbortController();
    loadClassroomPage(client, classId, { tab, assignmentId, submissionId }, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ key, unavailable: unavailable(error), retry: !unavailable(error) });
    });
    return () => controller.abort();
  }, [classId, client, key, prepare, role, refresh, tab, assignmentId, submissionId]);
  const reload = useCallback(() => setRefresh(value => value + 1), []);
  const onStep = useCallback(step => {
    if (!classId || !submissionId || params.get('step') === step) return;
    navigate(classroomLink(classId, { tab, assignment: assignmentId, submission: submissionId, step }), { replace: true });
  }, [assignmentId, classId, navigate, params, submissionId, tab]);
  const view = state.key === key ? state : null;
  const allowed = classroomRole(role) && (!prepare || role === 'teacher');
  return <div className="v-page v-classroom" lang={locale}>
    {allowed && view?.data ? classId
      ? <ClassroomRoom view={view.data} selection={selection} client={client} t={t} reload={reload} onStep={onStep} />
      : <ClassroomList list={view.data.list} client={client} prepare={prepare} t={t} />
      : <section className="v-card">
        <h1 className="v-title">{t('Classroom')}</h1>
        <p role="status">{t(!allowed || view?.unavailable ? 'This classroom is unavailable.'
          : view?.retry ? 'The classroom could not be loaded.' : 'Opening classroom…')}</p>
        {view?.retry && <ProductAction onClick={reload}>{t('Retry')}</ProductAction>}
        {classId && <ProductAction to="/dashboard/classes">{t('Back to classes')}</ProductAction>}
      </section>}
  </div>;
}

function ClassroomList({ list, client, prepare, t }) {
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
    <h1 className="v-title">{t(prepare ? 'Prepare an assignment' : 'Your classes')}</h1>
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
    <ProductAction variant="primary" type="submit" busy={action.busy}>{t('Create assignment draft')}</ProductAction>
    {actionMessage(action, t)}
  </form>;
}

function ClassroomRoom({ view, selection, client, t, reload, onStep }) {
  const { classroom, role } = view.detail;
  const classId = classroom.classId;
  const teacher = role === 'teacher';
  const open = useNavigate();
  const tab = teacher ? selection.tab : 'assignments';
  const panels = teacher ? ['assignments', 'roster', 'gradebook'] : ['assignments'];
  const label = { assignments: 'Assignments', roster: 'Roster', gradebook: 'Gradebook' };
  const onOpenWork = stored => open(classroomLink(classId, { assignment: stored.assignment.assignmentId,
    submission: stored.submission.submissionId, step: stored.draft?.step }));
  return <>
    <div className="v-classroom-actions"><ProductAction to="/dashboard/classes">{t('Back to classes')}</ProductAction>
      <ProductAction onClick={reload}>{t('Refresh classroom')}</ProductAction></div>
    <header>
      <h1 className="v-title">{classroom.name}</h1>
      {classroom.subject && <p className="v-muted">{classroom.subject}</p>}
    </header>
    {teacher && <nav className="v-classroom-actions" aria-label={t('Classroom sections')}>
      {panels.map(item => <Link key={item} to={classroomLink(classId, { tab: item })}
        className="v-button" aria-current={tab === item ? 'page' : undefined}>{t(label[item])}</Link>)}
    </nav>}
    {view.submission ? <>
      <ProductAction to={classroomLink(classId, { tab })}>{t(tab === 'gradebook' ? 'Back to gradebook' : 'Back to assignments')}</ProductAction>
      <ClassroomSubmissionPanel key={JSON.stringify([view.submission.submission.submissionId, view.submission.submission.state])}
        view={view.submission} client={client} t={t} reload={reload} onStep={onStep} />
    </> : view.assignment ? <>
      <ProductAction to={classroomLink(classId)}>{t('Back to assignments')}</ProductAction>
      {teacher ? <AssignmentDraftPanel key={view.assignment.assignmentId} assignment={view.assignment} client={client} t={t} reload={reload} />
        : <PublishedClasswork key={view.assignment.assignmentId} assignment={view.assignment} client={client} t={t} onOpen={onOpenWork} />}
    </> : tab === 'roster' && view.roster ? <Roster key={classId} roster={view.roster} classroom={classroom} client={client} t={t} reload={reload} />
      : tab === 'gradebook' && view.gradebook ? <Gradebook key={classId} gradebook={view.gradebook} client={client} t={t} />
        : <AssignmentList key={classId} detail={view.detail} client={client} t={t} />}
  </>;
}

function AssignmentList({ detail, client, t }) {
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
          <div className="v-muted">{item.version ? t('Published version {number}', { number: item.version }) : t('Unpublished draft')}
            {item.version && item.draftChanged && <> · {t('Unpublished changes')}</>}
            {item.state && <> · {t(classroomStateName[item.state])}</>}</div>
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
    <h2>{t('Roster')}</h2>
    <p>{t('Join code')} <code className="v-classroom-code">{classroom.joinCode}</code></p>
    {items.length ? <ul className="v-classroom-list">
      {items.map(row => <li key={row.enrollmentId}>
        <p>{row.name}</p>
        {removing === row.enrollmentId ? <div className="v-classroom-actions">
          <ProductAction busy={action.busy} onClick={() => revoke(row.enrollmentId)}>{t('Confirm removal')}</ProductAction>
          <ProductAction disabled={action.busy} onClick={() => setRemoving(null)}>{t('Cancel')}</ProductAction>
        </div> : <ProductAction onClick={() => setRemoving(row.enrollmentId)}>{t('Remove learner')}</ProductAction>}
      </li>)}
    </ul> : <p className="v-muted">{t('No learners have joined.')}</p>}
    {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more learners')}</ProductAction>}
    {actionMessage(action, t)}
  </section>;
}

function Gradebook({ gradebook, client, t }) {
  const [additional, setAdditional] = useState(null);
  const action = useClassroomCommand();
  const rows = [...gradebook.items, ...(additional?.items ?? [])];
  const after = additional ? additional.nextAfter : gradebook.nextAfter;
  async function more() {
    await action.run('gradebook:' + after, async () => {
      const next = await client.gradebook(gradebook.classId, after);
      setAdditional({ ...next, items: [...(additional?.items ?? []), ...next.items] });
    });
  }
  return <section className="v-card v-classroom-card" aria-label={t('Gradebook')}>
    <h2>{t('Gradebook')}</h2>
    {rows.length ? <div className="v-classroom-table" role="region" tabIndex={0} aria-label={t('Submitted work')}>
      <table>
        <thead><tr>{['Learner','Assignment','Status','Points'].map(label => <th scope="col" key={label}>{t(label)}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.submissionId}>
          <td>{row.learnerName}</td>
          <td><Link className="v-action-link" to={classroomLink(gradebook.classId,
            { tab: 'gradebook', assignment: row.assignmentId, submission: row.submissionId })}>{row.title}</Link></td>
          <td>{t(classroomStateName[row.state])}</td>
          <td>{row.points === null ? '—' : t('{points} of {total} points', { points: row.points, total: row.maxPoints })}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="v-muted">{t('No submitted work yet.')}</p>}
    {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more submissions')}</ProductAction>}
    {actionMessage(action, t)}
  </section>;
}

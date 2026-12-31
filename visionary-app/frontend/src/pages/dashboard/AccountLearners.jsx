import { SearchField, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { ChevronRight, Search } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { classroomLink, learnerDirectoryParams, learnerDirectorySelection } from '@/services/classroomClient';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import WorkspaceInvite from '@/components/dashboard/WorkspaceInvite';
import ProductState from '@/components/ui/ProductState';
import StudyArt from '@/components/ui/StudyArt';
import { TeacherAccess, usePersonalTeacher } from '@/components/dashboard/TeacherStudio';
import ReadRecovery from '@/components/dashboard/ReadRecovery';
import { readFailure } from '@/lib/readRecovery';
import ProductAction from '@/components/ui/ProductAction';
import { ClassPortrait } from '@/components/dashboard/ClassStudio';
import '@/styles/classroom.css';

const path = '/dashboard/learners';
const unavailable = error => [400, 401, 403, 404, 409].includes(error?.status);
const linkTo = selection => {
  const params = new URLSearchParams(learnerDirectoryParams(selection));
  return path + (params.size ? '?' + params : '');
};

function ClassEnrollments({ rows, t, date }) {
  const { classId, className } = rows[0];
  const label = 'roster-' + classId;
  const [presence,setPresence]=useState('all');
  const connected=rows.filter(s=>s.online).length;
  const visible=rows.filter(s=>presence==='all'||Boolean(s.online)===(presence==='online'));
  return <section className="v-enrollments" aria-labelledby={label}>
    <h2 id={label}>
      <Link to={classroomLink(classId, { tab: 'roster' })}>
        <StudyArt title={className} featured activity="library" />
        <bdi>{className}</bdi>
        <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
      </Link>
    </h2>
    <div className="cs">
      <div className="cs-filters">
        {[['all','All students',rows.length],['online','Connected',connected],['offline','Offline',rows.length-connected]].map(
          ([key,title,count])=><button type="button" key={key} aria-pressed={presence===key} onClick={()=>setPresence(key)}>{t(title)} <small>{count}</small></button>
        )}
      </div>
      {!visible.length && <p>{t('No matching students.')}</p>}
    </div>
    <table className="cs-directory" role="table" aria-labelledby={label}>
      <thead className="sr-only" role="rowgroup"><tr role="row">
        <th role="columnheader" scope="col">{t('Student')}</th>
        <th role="columnheader" scope="col">{t('Joined')}</th>
        <th role="columnheader" scope="col"><span className="sr-only">{t('Classwork')}</span></th>
      </tr></thead>
      <tbody role="rowgroup">{visible.map(row => <tr role="row" key={row.enrollmentId}>
        <th role="rowheader" scope="row" id={'learner-' + row.enrollmentId}>
          <Link to={classroomLink(row.classId,{tab:'roster',student:row.enrollmentId})}>
            <ClassPortrait person={row} t={t}/>
            <bdi>{row.name}</bdi>
            <small>{t(row.online?'Connected':'Offline')}</small>
          </Link>
        </th>
        <td role="cell"><span aria-hidden="true">{t('Joined')}{' '}</span>
          <time dateTime={row.joinedAt}>{date.format(new Date(row.joinedAt))}</time>
        </td>
        <td role="cell"><ProductAction className="v-enrollment-action" variant="quiet" aria-describedby={'learner-' + row.enrollmentId + ' ' + label}
          to={classroomLink(row.classId, { tab: 'review', learner: row.enrollmentId })}>
          {t('Review submissions')}</ProductAction></td>
      </tr>)}</tbody>
    </table>
  </section>;
}

export default function AccountLearners() {
  const { ctx } = useWorkspace();
  if (!ctx) return null;
  return <LearnerDirectory key={JSON.stringify([ctx.personId, ctx.workspaceId, ctx.role])} scope={ctx} />;
}

function LearnerDirectory({ scope }) {
  const { workspaceId, role, locale } = scope;
  const [params, setParams] = useSearchParams();
  const { pathname, search } = useLocation();
  const { serverSession } = useAuth();
  const t = classroomCopy(locale);
  const teacher = role === 'teacher';
  const privateTools = usePersonalTeacher();
  const client = useClassroomClient(scope);
  const { classId, query, after } = learnerDirectorySelection(params);
  const selection = { classId, query, after };
  const key = JSON.stringify(selection);
  const seed = serverSession?.path === pathname + search && serverSession.classroomLearners?.workspaceId === workspaceId
    ? serverSession.classroomLearners : null;
  const initial = useRef(seed ? key : null);
  const [state, setState] = useState({ key, ...seed });
  const [retry, setRetry] = useState(0);

  const [online, setOnline] = useState(true);
  function refresh() {
    initial.current = null;
    setState({ key });
    setRetry(count => count + 1);
  }

  useEffect(() => {
    const update = connected => {
      if (!connected) {
        initial.current = null;
        setState({});
      }
      setOnline(connected);
    };
    const check = () => {
      initial.current = null;
      setRetry(count => count + 1);
    };
    const unsubscribe = onlineManager.subscribe(update);
    update(onlineManager.isOnline());
    window.addEventListener('focus', check);
    const timer=setInterval(()=>{if (teacher && !document.hidden && onlineManager.isOnline()) check();},15000);
    return () => {
      clearInterval(timer);
      unsubscribe();
      window.removeEventListener('focus', check);
    };
  }, [teacher]);

  useEffect(() => {
    if (!teacher || !online || initial.current === key && retry === 0) return;
    initial.current = null;
    const controller = new AbortController();
    client.learners({ classId, query, after }, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data });
    }, error => {
      if (!controller.signal.aborted) setState({ key, failure: readFailure(error), unavailable: unavailable(error), retry: !unavailable(error) });
    });
    return () => controller.abort();
  }, [after, classId, client, key, online, query, retry, teacher]);

  const view = teacher && state.key === key ? state : null;
  const result = online && view?.data;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  function find(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setParams(learnerDirectoryParams({ classId, query: String(form.get('q') ?? '').trim(), after: null }));
  }

  const groups = new Map();
  for (const row of result?.items ?? []) {
    if (!groups.has(row.classId)) groups.set(row.classId, []);
    groups.get(row.classId).push(row);
  }
  const hasFilter = Boolean(query);
  const showFilter = hasFilter || groups.size > 0;
  return <div className="v-page v-class-main learner-index" lang={locale}>
    <header className="v-class-context">
      <h1 className="v-title">{t('Students')}</h1>
      {teacher && (classId
        ? <ProductAction variant="quiet" to={linkTo({ ...selection, classId: null, after: null })}>{t('Students in all classes')}</ProductAction>
        : <ProductAction variant="quiet" to="/dashboard/classes">{t('Your classes')}</ProductAction>)}
      {teacher && showFilter && <form className="learner-find" role="search" action={path} method="get" onSubmit={find}>
        {classId && <input type="hidden" name="class" value={classId} />}
        <SearchField key={query} label={t('Find a student')} clearLabel={t('Clear search')}
          defaultValue={query} inputProps={{ name: 'q', autoComplete: 'off', maxLength: 100 }} />
        <ProductAction type="submit" variant="quiet" aria-label={t('Search students')} title={t('Search students')}>
            <Search size={20} aria-hidden="true" />
        </ProductAction>
        {hasFilter && <ProductAction variant="quiet" to={linkTo({ classId, query: '', after: null })}>{t('Clear filter')}</ProductAction>}
      </form>}
    </header>
    {privateTools && !classId && !after && !hasFilter && online && view?.failure?.status===404
      ? <TeacherAccess locale={locale} onRetry={refresh}/> : !teacher || view?.unavailable || view?.retry || !online
      ? <ReadRecovery error={view?.failure} offline={!online} blocked={!teacher || view?.unavailable} item={Boolean(classId)}
        title={t(!teacher || view?.unavailable ? 'This student directory is unavailable.' : 'Students could not be loaded.')}
        alternative={after || hasFilter ? { to: path, label: t('Students in all classes') } : undefined}
        onRetry={refresh} retryLabel={t('Retry')} />
      : !result && <WorkspaceSkeleton label={t('Opening student directory…')} />}
    {result && (groups.size > 0
      ? [...groups].map(([id, rows]) => <ClassEnrollments key={id} rows={rows} t={t} date={date} />)
      : hasFilter || after ? <ProductState className="v-class-intro"
        title={t(hasFilter ? 'No students match this search.' : 'No more students.')} description={result.className} />
      : <ProductState artwork={<EmptyArtwork kind="students" />} title={t('No students yet')}
        actions={result.className ? <ProductAction to={classroomLink(classId, { tab: 'roster' })}>
          <bdi>{result.className}</bdi>
        </ProductAction> : <WorkspaceInvite scope={scope} directory />} />)}
    {teacher && (after || result?.nextAfter) && <nav className="v-class-index-heading" aria-label={t('Student pages')}>
      {after && <ProductAction to={linkTo({ ...selection, after: null })}>{t('First page')}</ProductAction>}
      {result?.nextAfter && <ProductAction to={linkTo({ ...selection, after: result.nextAfter })}>{t('Next page')}</ProductAction>}
    </nav>}
  </div>;
}

import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { classroomLink, learnerDirectoryParams, learnerDirectorySelection } from '@/services/classroomClient';
import ProductAction from '@/components/ui/ProductAction';
import '@/styles/classroom.css';

const path = '/dashboard/learners';
const unavailable = error => [400, 401, 403, 404, 409].includes(error?.status);
const linkTo = selection => {
  const params = new URLSearchParams(learnerDirectoryParams(selection));
  return path + (params.size ? '?' + params : '');
};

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
  const client = useClassroomClient(scope);
  const { classId, query, after } = learnerDirectorySelection(params);
  const selection = { classId, query, after };
  const key = JSON.stringify(selection);
  const seed = serverSession?.path === pathname + search && serverSession.classroomLearners?.workspaceId === workspaceId
    ? serverSession.classroomLearners : null;
  const initial = useRef(seed ? key : null);
  const [state, setState] = useState({ key, ...seed });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!teacher || initial.current === key && retry === 0) return;
    initial.current = null;
    const controller = new AbortController();
    client.learners({ classId, query, after }, controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ key, data });
    }, error => {
      if (!controller.signal.aborted) setState({ key, unavailable: unavailable(error), retry: !unavailable(error) });
    });
    return () => controller.abort();
  }, [after, classId, client, key, query, retry, teacher]);

  const view = teacher && state.key === key ? state : null;
  const result = view?.data;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  function find(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setParams(learnerDirectoryParams({ classId, query: String(form.get('q') ?? '').trim(), after: null }));
  }

  return <div className="v-page v-classroom" lang={locale}>
    <header className="v-classroom-card">
      <h1 className="v-title">{t('Learners')}</h1>
      {teacher && <div className="v-classroom-actions">
        <ProductAction to="/dashboard/classes">{t('Your classes')}</ProductAction>
        {classId && <ProductAction to={linkTo({ ...selection, classId: null, after: null })}>{t('Learners in all classes')}</ProductAction>}
      </div>}
    </header>
    {teacher && <section className="v-card v-classroom-card">
      {result?.className && <h2>{result.className}</h2>}
      <form className="v-classroom-fields" action={path} method="get" onSubmit={find}>
        {classId && <input type="hidden" name="class" value={classId} />}
        <label>{t('Find a learner')}<input key={query} className="v-field" name="q" type="search" maxLength={100} defaultValue={query} /></label>
        <ProductAction type="submit">{t('Search learners')}</ProductAction>
      </form>
      {result?.items.length > 0 && <div className="v-classroom-table" role="region" tabIndex={0} aria-label={t('Class enrollments')}>
        <table>
          <thead><tr>
            <th scope="col">{t('Learner')}</th><th scope="col">{t('Class')}</th>
            <th scope="col">{t('Joined')}</th><th scope="col">{t('Classwork')}</th>
          </tr></thead>
          <tbody>{result.items.map(row => <tr key={row.enrollmentId}>
            <th scope="row">{row.name}</th>
            <td><Link className="v-action-link" to={classroomLink(row.classId, { tab: 'roster' })}>{row.className}</Link></td>
            <td><time dateTime={row.joinedAt}>{date.format(new Date(row.joinedAt))}</time></td>
            <td><ProductAction to={classroomLink(row.classId, { tab: 'review', learner: row.enrollmentId })}>
              {t('Review submissions')}</ProductAction></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {result?.items.length === 0 && <p className="v-muted">
        {t(query ? 'No learners match this search.' : 'No learners have joined.')}</p>}
      {(after || result?.nextAfter) && <div className="v-classroom-actions">
        {after && <ProductAction to={linkTo({ ...selection, after: null })}>{t('First page')}</ProductAction>}
        {result?.nextAfter && <ProductAction to={linkTo({ ...selection, after: result.nextAfter })}>{t('Next page')}</ProductAction>}
      </div>}
      {!result && <p role="status">{t(view?.unavailable ? 'This learner directory is unavailable.'
        : view?.retry ? 'Learners could not be loaded.' : 'Opening learner directory…')}</p>}
      {view?.retry && <ProductAction onClick={() => { setState({ key }); setRetry(count => count + 1); }}>{t('Retry')}</ProductAction>}
    </section>}
    {!teacher && <p role="status">{t('This learner directory is unavailable.')}</p>}
  </div>;
}

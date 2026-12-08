import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useClassroomCommand } from '@/hooks/useClassroomCommand';
import { classroomCopy } from '@/lib/classroomCopy';
import { classroomClient, classroomLink } from '@/services/classroomClient';
import { curriculumCatalogParams, curriculumCatalogSelection } from '@/services/classroomCurriculum';
import ProductAction from '@/components/ui/ProductAction';
import '@/styles/classroom.css';

const libraryPath = '/dashboard/library';
const rootSelection = { releaseId: null, topicId: null, query: '', after: null };
const sourceLabel = {
  syllabus: 'Open official syllabus',
  textbook: 'Open official textbook',
  'exam-notification': 'Open official exam notice',
};
const releaseLabel = release => [release.board, release.grade, release.exam, release.state].filter(Boolean).join(' · ') ||
  release.academicYear;
const releaseEdition = (release, t) => [release.academicYear,
  t('Curriculum revision {number}', { number: release.revision }), release.medium.toUpperCase()].join(' · ');
const topicPath = topic => [topic.subject, topic.book, topic.chapter].filter((value, index, list) => list.indexOf(value) === index).join(' · ');

export function AssignedCurriculum({ curriculum, t }) {
  if (!curriculum) return null;
  return <div className="v-classroom-material" aria-label={t('Assigned curriculum')} role="group">
    {curriculum.status === 'unavailable' ? <p className="v-notice">{t('The assigned curriculum source is unavailable.')}</p> : <>
      <p className="v-muted">{t('Assigned curriculum')}</p>
      <CurriculumDetails material={curriculum} t={t} />
    </>}
  </div>;
}

function CurriculumDetails({ material, t }) {
  const { topic, release, source } = material;
  return <>
    <strong>{topic.title}</strong>
    <p className="v-muted">{topicPath(topic)}</p>
    <p className="v-muted">{releaseLabel(release)} · {releaseEdition(release, t)}</p>
    {topic.section && <p>{t('Source section {section}', { section: topic.section })}</p>}
    <p>{source.provider} · {source.version}</p>
    <ProductAction href={source.officialUrl} target="_blank" rel="noreferrer">{t(sourceLabel[source.kind])}</ProductAction>
  </>;
}

function CatalogResults({ client, selection, initial, standalone = false, onSelect, onAttach, t }) {
  const { releaseId, topicId, query, after } = selection;
  const key = JSON.stringify([releaseId, topicId, query, after]);
  const [retry, setRetry] = useState(0);
  const [read, setRead] = useState({ key, ...initial });
  const seeded = useRef(initial ? key : null);
  useEffect(() => {
    if (seeded.current === key && !retry) return;
    seeded.current = null;
    const controller = new AbortController();
    client.curriculumCatalog({ releaseId, topicId, query, after }, controller.signal).then(data => {
      if (!controller.signal.aborted) setRead({ key, data });
    }, error => {
      if (!controller.signal.aborted) setRead({ key, unavailable: [400, 401, 403, 404, 409].includes(error?.status), failed: true });
    });
    return () => controller.abort();
  }, [after, client, key, query, releaseId, retry, topicId]);

  const view = read.key === key ? read : null;
  const catalog = view?.data;
  const root = [releaseId, topicId, after].every(value => !value);

  function go(next) {
    if (!standalone) return { onClick: () => onSelect(next) };
    const params = curriculumCatalogParams(next);
    return { to: libraryPath + (params.size ? '?' + params : '') };
  }
  function search(event) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    onSelect({ releaseId, topicId: null, query: String(input.get('q') ?? '').trim(), after: null });
  }

  return <div className="v-classroom-card v-curriculum-catalog">
    {!root && <div className="v-classroom-actions">
      <ProductAction {...go(rootSelection)}>{t('All releases')}</ProductAction>
      {topicId && <ProductAction {...go({ ...rootSelection, releaseId })}>{t('Back to topics')}</ProductAction>}
    </div>}
    {!catalog ? <div className="v-classroom-card">
      <p role="status">{t(view?.unavailable ? 'This curriculum selection is unavailable.'
        : view?.retry || view?.failed ? 'The curriculum could not be loaded.' : 'Opening curriculum…')}</p>
      {(view?.retry || view?.failed) && !view.unavailable && <ProductAction onClick={() => {
        setRead({ key });
        setRetry(count => count + 1);
      }}>{t('Retry')}</ProductAction>}
    </div> : catalog.material ? <div className="v-classroom-material">
      <CurriculumDetails material={catalog.material} t={t} />
      {onAttach && <div className="v-classroom-actions">
        <ProductAction variant="primary" onClick={() => onAttach(catalog.material)}>{t('Attach this topic')}</ProductAction>
      </div>}
    </div> : catalog.release ? <>
      <h2>{releaseLabel(catalog.release)}</h2>
      <p className="v-muted">{releaseEdition(catalog.release, t)}</p>
      <form className="v-classroom-fields" method="get" action={standalone ? libraryPath : undefined} onSubmit={search}>
        <input type="hidden" name="release" value={releaseId} />
        <label>{t('Find a topic')}<input key={releaseId + ':' + query} className="v-field" type="search"
          name="q" maxLength={100} defaultValue={query} /></label>
        <ProductAction type="submit">{t('Search topics')}</ProductAction>
      </form>
      {catalog.topics.length ? <ul className="v-classroom-list">
        {catalog.topics.map(topic => <li key={topic.id}>
          <ProductAction {...go({ ...rootSelection, releaseId, topicId: topic.id })}>{topic.title}</ProductAction>
          <p className="v-muted">{topicPath(topic)}</p>
        </li>)}
      </ul> : <p className="v-muted">{t('No published topics match this search.')}</p>}
    </> : catalog.releases.length ? <ul className="v-classroom-list">
      {catalog.releases.map(release => <li key={release.id}>
        <ProductAction {...go({ ...rootSelection, releaseId: release.id })}>{releaseLabel(release)}</ProductAction>
        <p className="v-muted">{releaseEdition(release, t)}</p>
      </li>)}
    </ul> : <p className="v-muted">{t('No published curriculum is available.')}</p>}
    {catalog && (after || catalog.nextAfter) && <div className="v-classroom-actions">
      {after && <ProductAction {...go({ ...selection, after: null })}>{t('First page')}</ProductAction>}
      {catalog.nextAfter && <ProductAction {...go({ ...selection, after: catalog.nextAfter })}>{t('Next page')}</ProductAction>}
    </div>}
  </div>;
}

export function CurriculumPicker({ client, disabled, onAttach, t }) {
  const dialog = useRef(null);
  const titleId = useId();
  const [selection, select] = useState(rootSelection);
  const [open, setOpen] = useState(false);
  return <>
    <ProductAction disabled={disabled} onClick={() => {
      select(rootSelection);
      setOpen(true);
      dialog.current?.showModal();
    }}>{t('Choose curriculum topic')}</ProductAction>
    <dialog ref={dialog} className="v-card v-classroom-dialog v-classroom-picker" aria-labelledby={titleId}
      onClose={() => setOpen(false)}>
      <div className="v-classroom-actions v-classroom-between">
        <h3 id={titleId}>{t('Published curriculum')}</h3>
        <ProductAction autoFocus onClick={() => dialog.current?.close()}>{t('Cancel')}</ProductAction>
      </div>
      {open && <CatalogResults client={client} selection={selection} onSelect={select} t={t} onAttach={material => {
        onAttach({ status: 'ready', ...material });
        dialog.current?.close();
      }} />}
    </dialog>
  </>;
}

export function ClassroomLibrary({ library, classroom, client, t }) {
  const [extra, setExtra] = useState(null);
  const action = useClassroomCommand();
  const items = [...library.items, ...(extra?.items ?? [])];
  const after = extra ? extra.nextAfter : library.nextAfter;
  async function more() {
    await action.run('library:' + after, async () => {
      const page = await client.classLibrary(classroom.classId, after);
      setExtra({ ...page, items: [...(extra?.items ?? []), ...page.items] });
    });
  }
  return <section className="v-card v-classroom-card">
    <h2>{t('Class library')}</h2>
    {items.length ? <ul className="v-classroom-list">{items.map(item => <li key={item.assignmentId}>
      <article className="v-classroom-card">
        <header>
          <h3>{item.title}</h3>
          <p className="v-muted">{t('Published version {number}', { number: item.version })}</p>
        </header>
        <AssignedCurriculum curriculum={item.curriculum} t={t} />
        <ProductAction to={classroomLink(classroom.classId, { tab: 'library', assignment: item.assignmentId,
          submission: item.submissionId })}>{t('Open assignment')}</ProductAction>
      </article>
    </li>)}</ul> : <p className="v-muted">{t('No curriculum has been attached to published assignments.')}</p>}
    {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more materials')}</ProductAction>}
    {action.notice && <p role="alert" className="v-notice">{t(action.notice)}</p>}
  </section>;
}

function TeacherCatalog({ personId, workspaceId, locale }) {
  const [params, setParams] = useSearchParams();
  const { pathname, search } = useLocation();
  const { serverSession } = useAuth();
  const active = useRef(true);
  const client = useMemo(() => classroomClient({ personId, workspaceId, role: 'teacher' }, () => active.current,
    () => firebaseAuth.currentProfile()?.id), [personId, workspaceId]);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const initial = serverSession?.path === pathname + search && serverSession.classroomCatalog?.workspaceId === workspaceId
    ? serverSession.classroomCatalog : null;
  const t = classroomCopy(locale);
  return <div className="v-page v-classroom" lang={locale}>
    <h1 className="v-title">{t('Published curriculum')}</h1>
    <section className="v-card">
      <CatalogResults client={client} selection={curriculumCatalogSelection(params)} initial={initial} standalone
        onSelect={next => setParams(curriculumCatalogParams(next))} t={t} />
    </section>
  </div>;
}

export default function ClassroomCurriculumLibrary() {
  const { ctx } = useWorkspace();
  if (ctx?.role !== 'teacher') return null;
  return <TeacherCatalog key={JSON.stringify([ctx.personId, ctx.workspaceId])}
    personId={ctx.personId} workspaceId={ctx.workspaceId} locale={ctx.locale} />;
}

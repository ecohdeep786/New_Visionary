import { subjectCopy } from '@/lib/subjectCopy';
import { useTeachingSubjects } from '@/hooks/useTeachingSubjects';
import { TeachingTopicProgress } from './SubjectProgress';
import TeacherLesson from './TeacherLesson';
import { TeachingLine } from './TeachingSubjects';
import { useEffect, useId, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { SearchField, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery from './ReadRecovery';
import { readFailure } from '@/lib/readRecovery';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useClassroomPages } from '@/hooks/useClassroomPages';
import { useClassroomClient } from '@/hooks/useClassroomClient';
import { classroomCopy } from '@/lib/classroomCopy';
import { classroomLink, preparationLink } from '@/services/classroomClient';
import { curriculumCatalogParams, curriculumCatalogSelection, topicSearchSelection } from '@/services/classroomCurriculum';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import ProductState from '@/components/ui/ProductState';
import StudyArt from '@/components/ui/StudyArt';
import ProductAction from '@/components/ui/ProductAction';
import CourseArtwork from '@/components/ui/CourseArtwork';
import { browseEditions, chapterGroups, groupEditions, groupTopics } from '@/lib/teachingLibrary';
import '@/styles/classroom.css';
import './teaching-library.css';

const libraryPath = '/dashboard/library';
const rootSelection = { releaseId: null, topicId: null, query: '', after: null };
const sourceLabel = {
  syllabus: 'Open official syllabus',
  textbook: 'Open official textbook',
  'exam-notification': 'Open official exam notice',
};
function EditionCover({ grade }) {
  const number = /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(grade)?.[1];
  return number
    ? <span className="edition-cover" aria-hidden="true" data-grade={number}>{number}</span>
    : <StudyArt activity="library" />;
}

const gradeName = (grade, t) => {
  const number = /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(grade)?.[1];
  return number ? t('Class {number}', {number}) : grade;
};
const compactEdition = (item, t) => [
  item.academicYear, item.medium.toUpperCase(), t('Revision {revision}', { revision: item.revision }),
].join(' · ');
const releaseLabel = release => [release.board, release.grade, release.exam, release.state].filter(Boolean).join(' · ') ||
  release.academicYear;
const releaseEdition = (release, t) => [release.academicYear,
  t('Curriculum revision {number}', { number: release.revision }), release.medium.toUpperCase()].join(' · ');
const topicPath = topic => [topic.subject, topic.book, topic.chapter].filter((value, index, list) => list.indexOf(value) === index).join(' · ');

export function AssignedCurriculum({ curriculum, t, compact = false }) {
  if (!curriculum) return null;
  if (compact && curriculum.status === 'ready') return <details className="v-class-topic" key={curriculum.reference.topicId}>
    <summary>
      <CourseArtwork subject={curriculum.topic.subject} />
      <span><span className="v-muted">{t('Assigned curriculum')}</span><strong dir="auto">{curriculum.topic.title}</strong></span>
      <ChevronDown size={18} aria-hidden="true" />
    </summary>
    <div className="v-classroom-material">
      <CurriculumDetails material={curriculum} t={t} showTitle={false} />
    </div>
  </details>;
  return <div className="v-classroom-material" aria-label={t('Assigned curriculum')} role="group">
    {curriculum.status === 'unavailable' ? <p className="v-notice">{t('The assigned curriculum source is unavailable.')}</p> : <>
      <p className="v-muted">{t('Assigned curriculum')}</p>
      <CurriculumDetails material={curriculum} t={t} />
    </>}
  </div>;
}

export { releaseLabel, releaseEdition, topicPath };

export function CurriculumDetails({ material, t, children, showTitle = true }) {
  const { topic, release, source } = material;
  const context = [topic.subject, topic.chapter].filter((value, index, list) => value !== topic.title && list.indexOf(value) === index).join(' · ');
  return <>
    {showTitle ? <div className="curriculum-topic">
      <CourseArtwork subject={topic.subject} />
      <div>
        <strong dir="auto">{topic.title}</strong>
        {context && <p className="v-muted" dir="auto">{context}</p>}
      </div>
    </div> : context && <p dir="auto">{context}</p>}
    {children}
    <div className="curriculum-reference">
      <p>{releaseLabel({ ...release, grade: gradeName(release.grade, t) })} · {compactEdition(release, t)}</p>
      {topic.book !== topic.subject && <p dir="auto">{topic.book}</p>}
      {topic.section && <p>{t('Source section {section}', { section: topic.section })}</p>}
      <p className="v-muted">{source.provider} · {source.version}</p>
    </div>
    <ProductAction href={source.officialUrl} target="_blank" rel="noreferrer" variant="quiet">
      {t(sourceLabel[source.kind])}<ArrowUpRight size={18} aria-hidden="true" />
    </ProductAction>
  </>;
}

function BoardShelf({ standalone, catalog, client, go, t, after, filter, onFilter }) {
  const searching = Boolean(filter.trim());
  const [library, setLibrary] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const more = Boolean(after || catalog.nextAfter);
  useEffect(() => {
    if (!searching || !more) return;
    const controller = new AbortController();
    const read = (cursor, signal) => client.curriculumCatalog({ ...rootSelection, after: cursor }, signal);
    async function search() {
      try {
        const first = after ? await read(null, controller.signal) : catalog;
        const releases = await browseEditions(first, read, controller.signal);
        if (!controller.signal.aborted) setLibrary({ catalog, releases });
      } catch {
        if (!controller.signal.aborted) setLibrary({ catalog, failed: true });
      }
    }
    search();
    return () => controller.abort();
  }, [after, catalog, client, searching, more, attempt]);
  const result = searching && more && library?.catalog === catalog ? library : null;
  const groups = groupEditions(result?.releases || catalog.releases, filter);
  const busy = searching && more && !result;
  const Heading = standalone ? 'h2' : 'h4';
  return <div className="board-shelf">
    <SearchField label={t('Find a board, class or exam')} clearLabel={t('Clear search')} value={filter}
      onValueChange={onFilter} inputProps={{ autoComplete: 'off' }} />
    {busy && <p role="status">{t('Searching the library…')}</p>}
    {result?.failed && <div role="alert">{t('Some results are unavailable.')} <ProductAction
      onClick={() => { setLibrary(null); setAttempt(value => value + 1); }}>{t('Retry')}</ProductAction></div>}
    {!busy && !result?.failed && !groups.length && <p role="status">{t('No matching curriculum')}</p>}
    {groups.map(({ key, name, volumes }) => <section key={key} className="board-group" aria-label={name || t('Published curriculum')}>
      <Heading dir="auto">{name || t('Published curriculum')}</Heading>
      <ul className="board-volumes">
        {volumes.map(release => {
          const label = gradeName(release.grade, t) || release.exam || release.academicYear;
          return <li key={release.id}>
            <ProductAction {...go({ ...rootSelection, releaseId: release.id })}>
              <EditionCover grade={release.grade} />
              <span className="book-caption">
                <strong><span className="sr-only">{name} </span>{label}</strong>
                <span>{[release.academicYear !== label && release.academicYear, release.medium.toUpperCase()].filter(Boolean).join(' · ')}</span>
                <small>{t('Revision {revision}', {revision: release.revision})}</small>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </ProductAction>
          </li>;
        })}
      </ul>
    </section>)}
  </div>;
}

function TopicList({ teaching, topics, go, releaseId, browse, t }) {
  return <div className="teacher-topics">
    {groupTopics(topics).map(group => <section key={group.key} aria-label={group.subject}>
      <header className="teacher-topic-head">
        <CourseArtwork subject={group.subject} />
        <div>
          <h3 dir="auto">{group.subject}</h3>
          {group.book !== group.subject && <p className="v-muted" dir="auto">{group.book}</p>}
          {teaching && <TeachingLine locale={teaching.locale}
            subject={teaching.subjects.find(row => row.release?.id === releaseId && row.title === group.subject) ||
              { title: group.subject, topicCount: 0, inLibrary: true }} />}
        </div>
      </header>
      {chapterGroups(group.topics).map(chapter => {
        const multiple = chapter.topics.length > 1;
        const fold = browse && multiple && Boolean(chapter.name);
        const content = <ul className="teacher-topic-list">
          {chapter.topics.map(topic => <li key={topic.id}>
            <ProductAction {...go({ ...rootSelection, releaseId, topicId: topic.id })}>
              <span dir="auto">
                {!multiple && chapter.name && chapter.name !== topic.title && <small>{chapter.name}</small>}
                <strong>{topic.title}</strong>
                {teaching && <TeachingTopicProgress teaching={teaching} releaseId={releaseId} topic={topic} />}
              </span>
              <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" />
            </ProductAction>
          </li>)}
        </ul>;
        if (fold) return <details key={chapter.id} className="teacher-topic-fold">
          <summary>
            <span dir="auto">{chapter.name}</span>
            <small>{t('{count} topics', { count: chapter.topics.length })}</small>
            <ChevronDown size={17} aria-hidden="true" />
          </summary>
          {content}
        </details>;
        return <div key={chapter.id} className="teacher-topic-chapter">
          {multiple && chapter.name && <h4 dir="auto">{chapter.name}</h4>}
          {content}
        </div>;
      })}
    </section>)}
  </div>;
}

function CatalogResults({ teaching, client, selection, initial, standalone = false, onSelect, onAttach, onCancel, t }) {
  const { releaseId, topicId, query, after } = selection;
  const key = JSON.stringify([releaseId, topicId, query, after]);
  const [boardFilter, setBoardFilter] = useState('');
  const topicInput = useRef(null);
  const clearedRelease = useRef(null);
  const lastSearch = useRef(null);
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
      if (!controller.signal.aborted) setRead({ key, failure: readFailure(error),
        unavailable: [400, 401, 403, 404, 409].includes(error?.status), failed: true });
    });
    return () => controller.abort();
  }, [after, client, key, query, releaseId, retry, topicId]);

  useEffect(() => {
    if (releaseId && !topicId) lastSearch.current = { releaseId, query, after, topicId: null };
  }, [releaseId, topicId, query, after]);
  const topicsLink = lastSearch.current?.releaseId === releaseId ? lastSearch.current : { ...rootSelection, releaseId };
  const view = read.key === key ? read : null;
  const catalog = view?.data;
  // Reloading the results unmounts SearchField. Restore its focus only after
  // an explicit clear, and only if the reader hasn't moved to another control.
  useEffect(() => {
    if (!clearedRelease.current) return;
    if (clearedRelease.current !== releaseId || topicId || query || after) {
      clearedRelease.current = null;
      return;
    }
    if (!view?.data && !view?.failed) return;
    clearedRelease.current = null;
    const input = topicInput.current;
    if (input && document.activeElement === document.body) input.focus({ preventScroll: true });
  }, [after, query, releaseId, topicId, view]);
  const draftId = teaching?.drafts.get(JSON.stringify([releaseId, topicId]));
  const text = teaching && subjectCopy(teaching.locale);
  const lookup = teaching?.pending ? 'loading' : teaching?.failed ? 'failed' : teaching?.partial ? 'limited' : null;
  const root = [releaseId, topicId, after].every(value => !value);

  function go(next) {
    if (!standalone) return { onClick: () => onSelect(next) };
    const params = curriculumCatalogParams(next);
    return { to: libraryPath + (params.size ? '?' + params : '') };
  }
  function search(event) {
    event.preventDefault();
    const input = new FormData(event.currentTarget);
    onSelect(topicSearchSelection(releaseId, input.get('q')));
  }

  return <div className="v-classroom-card v-curriculum-catalog">
    {!root && <div className="v-classroom-actions library-back">
      {!topicId && <ProductAction variant="quiet" {...go(rootSelection)}><ChevronLeft size={18} aria-hidden="true" />{t('All boards')}</ProductAction>}
      {topicId && <ProductAction variant="quiet" {...go(topicsLink)}><ChevronLeft size={18} aria-hidden="true" />{t('Back to topics')}</ProductAction>}
    </div>}
    {!catalog ? (view?.retry || view?.failed || view?.unavailable
      ? <ReadRecovery error={view.failure} item={!root} blocked={view.unavailable}
        title={t(view.unavailable ? 'This curriculum selection is unavailable.' : 'The curriculum could not be loaded.')}
        alternative={topicId ? { ...go(rootSelection), label: t('All boards') } :
          onCancel && { onClick: onCancel, label: t('Cancel') }}
        onRetry={() => { setRead({ key }); setRetry(count => count + 1); }} retryLabel={t('Retry')} />
      : <WorkspaceSkeleton label={t('Opening curriculum…')} />) : catalog.material ? <div className="v-classroom-material">
      <CurriculumDetails material={catalog.material} t={t}>
        {teaching && <TeachingTopicProgress teaching={teaching} releaseId={releaseId} topic={catalog.material.topic} />}
        {standalone && <div className="lesson-plan-action">
          {teaching && <TeacherLesson key={topicId} locale={teaching.locale}
            title={catalog.material.topic.title} subject={catalog.material.topic.subject}
            source={catalog.material.source.officialUrl}/>}
          {lookup && <p className="v-muted" role="status">{text(lookup)}</p>}
          {!teaching?.pending && <ProductAction variant="primary"
            to={draftId ? preparationLink(draftId) : '/dashboard/prepare?' + curriculumCatalogParams({releaseId,topicId})}>
            {t(draftId ? 'Edit lesson' : 'Plan a lesson')}<ChevronRight size={17} aria-hidden="true" />
          </ProductAction>}
        </div>}
      </CurriculumDetails>
      {onAttach && <div className="v-classroom-actions">
        <ProductAction variant="primary" onClick={() => onAttach(catalog.material)}>{t('Attach this topic')}</ProductAction>
      </div>}
    </div> : catalog.release ? <>
      <header className="library-volume">
        <EditionCover grade={catalog.release.grade} />
        <div><h2>{releaseLabel({ ...catalog.release, grade: gradeName(catalog.release.grade, t) })}</h2>
          <p className="v-muted">{compactEdition(catalog.release, t)}</p>
        </div>
      </header>
      <form className="v-classroom-fields library-lookup" method="get" action={standalone ? libraryPath : undefined} onSubmit={search}>
        <input type="hidden" name="release" value={releaseId} />
        <SearchField key={releaseId + ':' + query} label={t('Find a topic')} clearLabel={t('Clear search')}
          inputRef={topicInput}
          onClear={() => {
            if (query) {
              if (standalone) clearedRelease.current = releaseId;
              onSelect(topicSearchSelection(releaseId));
            }
          }}
          defaultValue={query} inputProps={{ name: 'q', maxLength: 100 }} />
        <ProductAction type="submit" aria-label={t('Search topics')}><Search size={20} aria-hidden="true"/><span className="sr-only">{t('Search topics')}</span></ProductAction>
      </form>
      {lookup && <p role="status" className="v-muted">{text(lookup)}</p>}
      {catalog.topics.length ? <TopicList teaching={teaching} topics={catalog.topics} go={go} releaseId={releaseId} browse={standalone && !query} t={t} />
        : <p role="status" className="v-muted">{t('No published topics match this search.')}</p>}
    </> : catalog.releases.length ? <BoardShelf standalone={standalone} catalog={catalog} client={client} go={go} t={t}
      after={after} filter={boardFilter} onFilter={setBoardFilter} /> : <p className="v-muted">{t('No published curriculum is available.')}</p>}
    {catalog && (releaseId || !boardFilter.trim()) && (after || catalog.nextAfter) && <div className="v-classroom-actions">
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
    <ProductAction disabled={disabled} aria-haspopup="dialog" onClick={() => {
      select(rootSelection);
      setOpen(true);
      dialog.current?.showModal();
    }}>{t('Choose curriculum topic')}</ProductAction>
    <dialog ref={dialog} className="v-card v-classroom-dialog v-classroom-picker" aria-labelledby={titleId}
      onClose={() => setOpen(false)}>
      <header className="teaching-section-heading">
        <h3 id={titleId} tabIndex={-1}>{t('Published curriculum')}</h3>
        <ProductAction variant="quiet" autoFocus onClick={() => dialog.current?.close()}>{t('Cancel')}</ProductAction>
      </header>
      {open && <CatalogResults client={client} selection={selection} onCancel={() => dialog.current?.close()} onSelect={next => {
        dialog.current.scrollTop = 0;
        dialog.current.querySelector('h3').focus({ preventScroll: true });
        select(next);
      }} t={t} onAttach={material => {
        onAttach({ status: 'ready', ...material });
        dialog.current?.close();
      }} />}
    </dialog>
  </>;
}

export function ClassroomLibrary({ student, library, classroom, client, t }) {
  const { items, after, action, more } = useClassroomPages(library, classroom.classId, client, 'items');
  if (!items.length && !after) return <ProductState artwork={<EmptyArtwork kind="reading" />}
    title={t('No materials yet')}
    description={t(student ? 'Materials your teacher adds to assignments will appear here.'
      : 'Publish an assignment with a curriculum topic to add it here.')}
    actions={!student && <ProductAction to={classroomLink(classroom.classId, { tab: 'assignments' })}>
      {t('Open assignments')}
    </ProductAction>} />;
  return <section className="v-card v-classroom-card v-class-library">
    <h2>{t('Class library')}</h2>
    {items.length > 0 && <ul className="v-classroom-list">{items.map(item => <li key={item.assignmentId}>
      <article className="v-classroom-card">
        <header>
          <h3>{item.title}</h3>
          <p className="v-muted">{t('Published version {number}', { number: item.version })}</p>
        </header>
        <AssignedCurriculum curriculum={item.curriculum} t={t} />
        <ProductAction to={classroomLink(classroom.classId, { tab: 'library', assignment: item.assignmentId,
          submission: item.submissionId })}>{t('Open assignment')}</ProductAction>
      </article>
    </li>)}</ul>}
    {after && <ProductAction busy={action.busy} onClick={more}>{t('Load more materials')}</ProductAction>}
    {action.notice && <p role="alert" className="v-notice">{t(action.notice)}</p>}
  </section>;
}

function TeacherCatalog({ personId, workspaceId, locale }) {
  const [params, setParams] = useSearchParams();
  const teaching = useTeachingSubjects({ personId, workspaceId, role: 'teacher', locale });
  const { pathname, search } = useLocation();
  const { serverSession } = useAuth();
  const client = useClassroomClient({ personId, workspaceId, role: 'teacher' });
  const initial = serverSession?.path === pathname + search && serverSession.classroomCatalog?.workspaceId === workspaceId
    ? serverSession.classroomCatalog : null;
  const t = classroomCopy(locale);
  return <div className="v-page v-classroom v-library-page" lang={locale}>
    <h1 className="v-title">{t(params.get('topic') ? 'Lesson topic' : params.get('release') ? 'Choose a topic' : 'Curriculum library')}</h1>
    <section className="v-library-catalog">
      <CatalogResults teaching={{ ...teaching, locale }} client={client} selection={curriculumCatalogSelection(params)} initial={initial} standalone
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

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { onlineManager, useIsRestoring } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { exampleContent, exampleCopy, exampleFor, exampleSettings, subjectExample } from '@/lib/chapterExamples';
import { exampleParams, examplePath, requestedCurriculum, resolvedCurriculum } from '@/lib/curriculumLinks';
import { notesFor } from '@/lib/chapterNotes';
import { studyArt } from '@/lib/studyArt';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import ExampleLibrary from './ExampleLibrary';
import { ExamplePrint } from './ExampleDiagram';
import VisionaryBotIcon from './visionaryBotIcon';
import StudyArt from '@/components/ui/StudyArt';
import { SearchField, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import EmptyArtwork from '@/components/ui/EmptyArtwork';
import { ChevronRight, PenLine, Plus, Search } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';
import { projectCopy, projectStatusLabel } from '@/lib/projectCopy';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { useLearningResume } from '@/hooks/useLearningResume';
import '@/styles/build-workspace.css';
import './project-library.css';

const subscribeOnline = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const onlineOnServer = () => true;

export default function PrivateProjectList({ client, locale, open, initialPage, accountId, workspaceId, lessonSessionId = null, personal, filters, onFilters }) {
  const restoring = useIsRestoring();
  const t = projectCopy(locale);
  const surface = connectedSurfaceCopy(locale);
  const online = useSyncExternalStore(subscribeOnline, isOnline, onlineOnServer);
  const { query, status } = filters;
  const searchInput = useRef(null);
  const search = query.trim();
  const [indexed, setIndexed] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [settledSearch, setSettledSearch] = useState(search);
  useEffect(() => {
    if (!search) { setSettledSearch(''); return; }
    const timer = window.setTimeout(() => setSettledSearch(search), 240);
    return () => window.clearTimeout(timer);
  }, [search]);
  const newProject = useRef(null);
  const returning = useRef(false);
  const [page, setPage] = useState(initialPage ?? null),
    [error, setError] = useState(false),
    [reload, setReload] = useState(0);
  const [title, setTitle] = useState(null),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState(null),
    [createError, setCreateError] = useState(false);
  const lock = useRef(false),
    generation = useRef(0);
  const fromLesson = lessonSessionId !== null;
  const checkLesson = fromLesson && personal && Boolean(lessonSessionId);
  const { read } = useLearningResume({ accountId, workspaceId, sessionId: checkLesson ? lessonSessionId : null });
  const source = read.data?.publishedLesson;
  const [params] = useSearchParams();
  const example = exampleParams(params);
  const notes = !example.explore && params.get('notes') === '1';
  const nodeId = personal && !fromLesson && (example.explore || notes) ? requestedCurriculum(params) : null;
  const outline = useCurriculumOutline(nodeId ? accountId : null, workspaceId, nodeId);
  const chapter = nodeId && !outline.isError && !outline.isPaused && resolvedCurriculum(outline.data, nodeId);
  const [picked, pick] = useState(null);
  const featured = example.explore && nodeId && outline.isSuccess && !outline.isPaused && subjectExample(outline.data,nodeId);
  const model = featured ? featured.model : chapter ? exampleFor(chapter.title, studyArt({ subject: chapter.trail[0].title }))
    : !nodeId && personal && !fromLesson ? picked : null;
  const guide = chapter && (notes || (example.explore && !model)) && notesFor(studyArt({ subject: chapter.trail[0].title }), example.teach ?? locale);
  const idea = guide ? { ...guide, project: (chapter.title + ' · ' + guide.name).slice(0, 180).replace(/[\uD800-\uDBFF]$/, '') }
    : model && exampleContent(model, example.teach ?? locale);
  const back = notes ? '/dashboard/learn?' + new URLSearchParams({ node: nodeId })
    : nodeId ? examplePath('learn', nodeId, example) : '/dashboard/build';
  const lesson = checkLesson && !read.isError && !read.isPaused && read.data?.session?.status === 'active' && source
    ? { sessionId: lessonSessionId, sourceRevision: read.data.session.sourceVersion } : null;
  const currentTitle = title ?? (lesson ? source.title.slice(0, 180) : idea?.project ?? '');
  const showForm = title !== null || Boolean(lesson || idea || pending);
  const filtered = status !== 'all' || Boolean(search);
  const hasProjects = Boolean(page?.items.length);
  const denied = [401, 403, 404, 409].includes(error?.status);
  const ready = online && !restoring;
  useEffect(() => {
    if (returning.current && newProject.current && ready) {
      returning.current = false;
      newProject.current.focus();
    }
  }, [page, ready, showForm]);
  useEffect(() => {
    if (!ready || search !== settledSearch) return;
    const current = ++generation.current;
    setError(false);
    client.list({ status, search }).then(result => {
      if (generation.current !== current) return;
      if (result.items.length) setIndexed(true);
      setPage(result);
    }).catch(reason => {
      if (generation.current !== current) return;
      setPage(null);
      setError(reason ?? true);
    });
    return () => { generation.current++; };
  }, [client, status, search, settledSearch, reload, ready]);

  function changeFilter(next) {
    if (next.status === status && next.query.trim() === search) { onFilters(next); return; }
    generation.current++;
    setError(false);
    setPage(null);
    onFilters(next);
  }

  async function more() {
    if (!ready || lock.current || !page?.next) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    const current = generation.current;
    try {
      const next = await client.list({ status, search, after: page.next });
      if (current === generation.current) setPage({ items: [...page.items, ...next.items], next: next.next });
    } catch (reason) {
      if (current === generation.current) {
        if ([401, 403, 404, 409].includes(reason?.status)) setPage(null);
        setError(reason ?? true);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function create(e) {
    e.preventDefault();
    if (!ready || lock.current || !currentTitle.trim() || (fromLesson && !lesson && !pending)) return;
    const cmd = pending ?? { key: crypto.randomUUID(), title: currentTitle.trim(), lesson, ideaModel: guide ? guide.model : idea ? model : null, lessonTitle: lesson ? source.title : null };
    lock.current = true;
    setBusy(true);
    setTitle(cmd.title);
    setPending(cmd);
    setCreateError(false);
    try {
      const project = await client.create(cmd.key, cmd.title, cmd.lesson);
      if (cmd.lesson) {
        const confirmed = (await client.current(project.projectId)).project.learningOrigin;
        if (confirmed?.sessionId !== cmd.lesson.sessionId || confirmed.sourceRevision !== cmd.lesson.sourceRevision)
          throw Error('Unverified project lesson.');
      }
      open(project.projectId, cmd.ideaModel, example.teach);
    } catch (e) {
      setCreateError(e ?? true);
      if (e.code === 'curriculum_source_changed') void read.refetch();
      if ([400, 401, 403, 404, 409].includes(e.status)) setPending(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const start = <ProductAction ref={newProject} variant="primary" disabled={!ready || busy} onClick={() => {
    setCreateError(false);
    setTitle('');
  }}>
    <Plus size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
    {t('New project')}
  </ProductAction>;
  const cancel = () => {
    returning.current = true;
    setTitle(null);
    pick(null);
    setCreateError(false);
    setPending(null);
    if (pending) {
      setPage(null);
      setReload(n => n + 1);
    }
  };
  const single = page?.items.length === 1 && !page.next && !filtered && !query;
  const filtersVisible = !single || showFilters;
  const empty = page && !hasProjects && !filtered && !fromLesson && !showForm && !query;
  const lessonNotice = fromLesson && !lesson && !pending && (
    <ProductPanel variant="plain" className="v-project-lesson-state">
      <p role="status">{t(checkLesson && read.isPending && !read.isPaused
        ? 'Checking the saved lesson…' : 'This published lesson is unavailable.')}</p>
      <ProductAction variant="quiet" to="/dashboard/build">{t('Back to projects')}</ProductAction>
      {checkLesson && (read.isError || read.isPaused) && <ProductAction onClick={() => read.refetch()}
        disabled={!ready || read.isFetching || read.isPaused}>{t('Retry')}</ProductAction>}
    </ProductPanel>
  );
  if (nodeId !== null && !idea && !pending && title === null) {
    return <div className="v-page v-build-page" lang={locale}>
      <h1 className="v-title">{t('New project')}</h1>
      <p role="status">{exampleCopy(locale)(nodeId && outline.isPending && !outline.isPaused ? 'Checking the chapter…' : 'This example is unavailable.')}</p>
      <ProductAction to="/dashboard/build">{t('Back to projects')}</ProductAction>
      {nodeId && (outline.isError || outline.isPaused) && <ProductAction onClick={() => outline.refetch()}>{t('Retry')}</ProductAction>}
    </div>;
  }
  if (showForm) {
    return (
      <div className="v-page v-build-page v-build-create" lang={locale}>
        {!online && <p className="v-muted" role="status">{t('Reconnect to open or create a project.')}</p>}
        {lessonNotice}
        <div className="v-project-create-layout">
          <ProductPanel as="form" variant="soft" className="v-project-form" onSubmit={create} aria-busy={busy}>
            <div className="v-project-form-head">
              <span className="v-project-form-mark" aria-hidden="true"><PenLine size={20} strokeWidth={1.75} className="shrink-0" /></span>
              <div className="v-project-form-copy">
                <h1 className="v-project-create-title">{t('New project')}</h1>
                {guide ? <ol className="project-note-prompts">{guide.prompts.map(line => <li key={line}>{line}</li>)}</ol>
                  : <p className="v-muted">{idea ? idea.brief : t('Start with a private document. You can save versions as you work.')}</p>}
              </div>
            </div>
            {(pending?.lessonTitle || lesson) && <p className="v-muted v-project-from-lesson">
              {t('From lesson')} · <Link className="v-action-link" to={'/dashboard/learn?' + new URLSearchParams({session: lessonSessionId})}>
                {pending?.lessonTitle ?? source.title}
              </Link>
            </p>}
            <label>{t('Project title')}
              <input autoFocus={!fromLesson} className="v-field" maxLength={180} required disabled={busy || !!pending}
                placeholder={t('Untitled project')} value={currentTitle} onChange={event => setTitle(event.target.value)} />
            </label>
            {createError && <div role="alert">
              <p>{t(createError.code === 'curriculum_source_changed' ? 'This lesson uses an earlier edition.'
                : [401, 403, 404].includes(createError.status) ? 'Check your workspace and try again.'
                  : 'The project could not be confirmed. Retry to check it.')}</p>
              <RequestReference id={createError.requestId} locale={locale} />
            </div>}
            <div className="v-project-form-actions">
              <ProductAction type="submit" variant="primary" busy={busy}
                disabled={!ready || !currentTitle.trim() || (fromLesson && !lesson && !pending)}>
                {t(busy ? 'Creating…' : pending ? 'Retry' : 'Create project')}
              </ProductAction>
              <ProductAction variant="quiet" disabled={busy} {...(fromLesson || nodeId ? { to: back } : { onClick: cancel })}>
                {idea && nodeId ? exampleCopy(locale)(notes ? 'Back to chapter' : 'Back to example') : t('Cancel')}
              </ProductAction>
            </div>
          </ProductPanel>
          <aside className="v-project-create-preview" aria-label={t('Preview')}>
            <p className="v-project-preview-label">{t('Preview')}</p>
            <div className="v-project-create-card">
              {idea && !guide ? <ExamplePrint model={model} setting={exampleSettings(model, Number(example.setting))}/>
                : <StudyArt subject={chapter?.trail?.[0]?.title} title={currentTitle} activity="build" featured />}
              <p className="v-project-create-name">{currentTitle.trim() || t('Untitled project')}</p>
              {!currentTitle.trim() ? <p>{t('Name your project to save it.')}</p> :
                idea && <p>{t('Your projects are private.')}</p>}
              <span className="v-document-status" data-status="draft">{projectStatusLabel('draft', t)}</span>
            </div>
          </aside>
        </div>
      </div>
    );
  }
  return (
    <div className="v-page v-build-page" lang={locale}>
      <header className="v-project-heading">
        <h1 className="v-title">{params.get('documents')==='1' ? 'Documents & code' : surface('Build')}</h1>
        {params.get('documents')==='1' ? <ProductAction className="v-companion-tool" variant="quiet" to="/dashboard/build">Back to Build</ProductAction> :
        <ProductAction className="v-companion-tool" variant="quiet" to="/dashboard/ask">
          <VisionaryBotIcon size={18} />{surface('Ask')}
        </ProductAction>}
        {!fromLesson && (hasProjects || filtered || indexed || query) && !empty && start}
      </header>
      {!online && <p className="v-muted" role="status">{t('Reconnect to open or create a project.')}</p>}
      {lessonNotice}
      <ProductPanel variant="plain" className="v-project-collection" aria-label={t('My projects')}>
        {(hasProjects || filtered || indexed || query) && !empty && <div className="project-index-actions" data-condensed={single || undefined}>
          <h2>{t('Private projects')}</h2>
          {single && <button type="button" className="v-action-link project-filter-toggle" aria-expanded={showFilters}
            aria-controls="project-filters" onClick={() => {
              setShowFilters(!showFilters);
              if (!showFilters) requestAnimationFrame(() => searchInput.current?.focus());
            }}>
            <Search size={17} aria-hidden="true"/>{t('Search and filter')}
          </button>}
          <div id="project-filters" hidden={!filtersVisible}>
            <SearchField className="project-find" inputRef={searchInput} label={t('Find a project')}
              inputProps={{ disabled: !ready || busy, maxLength: 180, autoComplete: 'off' }}
              value={query} onValueChange={value => changeFilter({ status, query: value })} clearLabel={t('Clear search')} />
            <select className="v-field" aria-label={t('Project status')} disabled={!ready || busy}
              value={status} onChange={event => changeFilter({ query, status: event.target.value })}>
              {['all', 'draft', 'in-progress', 'completed'].map(s =>
                <option key={s} value={s}>{projectStatusLabel(s, t)}</option>)}
            </select>
          </div>
        </div>}
        <div className="v-project-collection-body">
          {error && online && <div role="alert"><ProductState title={t(denied ? 'Project access is unavailable.' : 'Projects could not be loaded.')}
            description={denied ? t('Check your workspace and try again.') : undefined}
            actions={<ProductAction busy={busy} onClick={() => page?.next ? more() : setReload(n => n + 1)}>{t('Retry')}</ProductAction>}>
            <RequestReference id={error.requestId} locale={locale} />
          </ProductState></div>}
          {!page && !error && online && <WorkspaceSkeleton label={t('Loading projects…')} />}
          {empty && online && <ProductState className="v-project-start" artwork={<EmptyArtwork kind="project" />} title={t('No projects yet')}
            description={personal && !fromLesson ? t('Start with a private document or choose an idea.') : t('Your projects are private.')}
            actions={start} />}
          {filtered && page && !hasProjects && online && <ProductState className="v-project-start" title={t('No matching projects')}
            description={t('Try another title or status.')} live="status" />}
          {hasProjects && <ul className="project-index" data-featured={single || undefined}>
            {page.items.map(project => (
              <li key={project.projectId}>
                <Link className="project-index-link" to={'?artifact=' + encodeURIComponent(project.projectId)}
                  aria-disabled={!online || undefined} onClick={e => { if (!online) e.preventDefault(); }}>
                  <StudyArt title={project.title} activity="build" featured />
                  <span className="project-index-name">
                    <strong dir="auto">{project.title}</strong>
                    <span>{project.currentRevision > 0
                      ? t('Revision {number}', { number: project.currentRevision }) : surface('Draft project')}</span>
                  </span>
                  <span className="project-index-status" data-status={project.status}>{projectStatusLabel(project.status, t)}</span>
                  <span className="project-index-open" aria-hidden="true">{t('Open project')}</span>
                  <ChevronRight size={17} strokeWidth={1.75} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>}
          {page?.next && !error && <ProductAction className="v-project-more" disabled={!ready} busy={busy} onClick={more}>
            {t('Show more')}
          </ProductAction>}
        </div>
      </ProductPanel>
      {personal && page && !error && !fromLesson && !filtered && !query && !page.next && online &&
        <ExampleLibrary locale={locale} disabled={!ready || busy} onPick={key => {
          setCreateError(false);
          pick(key);
        }}/>}
    </div>
  );
}

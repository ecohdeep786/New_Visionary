import { useEffect, useRef, useState } from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Plus, Shapes } from 'lucide-react';
import WorkspaceIntro from './WorkspaceIntro';
import WorkspaceDetails from './WorkspaceDetails';
import SpotIllustration from '@/components/landing/SpotIllustration';
import { projectCopy } from '@/lib/projectCopy';
import { roomCopy } from '@/lib/roomCopy';
import { workspacePresentationCopy } from '@/lib/workspacePresentationCopy';
import { useLearningResume } from '@/hooks/useLearningResume';

export default function PrivateProjectList({ client, locale, open, initialPage, accountId, workspaceId, lessonSessionId = null, personal }) {
  const restoring = useIsRestoring();
  const t = projectCopy(locale),
    [search, setSearch] = useState(''),
    [status, setStatus] = useState('all');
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
  const lesson = checkLesson && !read.isError && !read.isPaused && read.data?.session?.status === 'active' && source
    ? { sessionId: lessonSessionId, sourceRevision: read.data.session.concept.sourceVersion } : null;
  const currentTitle = title ?? (lesson ? source.title.slice(0, 180) : '');
  const showForm = title !== null || Boolean(lesson || pending);
  useEffect(() => {
    const current = ++generation.current;
    if (current > 1 || !initialPage) setPage(null);
    setError(false);
    const timer = setTimeout(
      () =>
        client
          .list({ search, status })
          .then((result) => {
            if (generation.current === current) setPage(result);
          })
          .catch(() => {
            if (generation.current === current) setError(true);
          }),
      search ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [client, search, status, reload]);
  async function more() {
    if (lock.current || !page?.next) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    const current = generation.current;
    try {
      const next = await client.list({ search, status, after: page.next });
      if (current === generation.current) setPage({ items: [...page.items, ...next.items], next: next.next });
    } catch {
      if (current === generation.current) setError(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function create(e) {
    e.preventDefault();
    if (lock.current || !currentTitle.trim() || (fromLesson && !lesson && !pending)) return;
    const cmd = pending ?? { key: crypto.randomUUID(), title: currentTitle.trim(), lesson, lessonTitle: lesson ? source.title : null };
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
      open(project.projectId);
    } catch (e) {
      setCreateError(e.code === 'curriculum_source_changed' ? 'edition' : true);
      if (e.code === 'curriculum_source_changed') void read.refetch();
      if ([400, 401, 403, 404, 409].includes(e.status)) setPending(null);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="v-page v-build-page" lang={locale}>
      <WorkspaceIntro
        eyebrow={t('Create and reflect')}
        title={t('Build something of your own')}
        description={t('Bring your ideas, evidence, and experiments together.')}
        icon={Shapes}
      >
        {!fromLesson && <button
          className="v-button primary"
          disabled={restoring || title !== null}
          onClick={() => {
            setTitle('');
            setCreateError(false);
          }}
        >
          <Plus size={16} />
          {t('New project')}
        </button>}
      </WorkspaceIntro>
      {fromLesson && !lesson && !pending && (
        <section className="v-card">
          <p role="status">{t(checkLesson && read.isPending && !read.isPaused
            ? 'Checking the saved lesson…' : 'This published lesson is unavailable.')}</p>
          <Link className="v-action-link" to="/dashboard/build">{t('Back to projects')}</Link>
          {checkLesson && (read.isError || read.isPaused) && <button className="v-button ml-3" type="button"
            onClick={() => read.refetch()} disabled={read.isFetching || read.isPaused}>{t('Retry')}</button>}
        </section>
      )}
      {showForm && (
        <form className="v-card" onSubmit={create}>
          {(pending?.lessonTitle || lesson) && <p className="v-muted mb-4 break-words">
            {t('From lesson')} · <Link className="v-action-link" to={'/dashboard/learn?' + new URLSearchParams({session: lessonSessionId})}>
              {pending?.lessonTitle ?? source.title}
            </Link>
          </p>}
          <label>
            {t('Project title')}
            <input
              autoFocus={!fromLesson}
              className="v-field mt-2"
              maxLength={180}
              disabled={busy || !!pending}
              value={currentTitle}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {createError && (
            <p role="status" className="v-notice">
              {t(createError === 'edition' ? 'This lesson uses an earlier edition.' : 'The project could not be confirmed. Retry to check it.')}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <button className="v-button primary" disabled={restoring || busy || !currentTitle.trim() || (fromLesson && !lesson && !pending)}>
              {t(pending ? 'Retry' : 'Create project')}
            </button>
            {fromLesson ? <Link className="v-button" to="/dashboard/build">{t('Cancel')}</Link> : <button
              className="v-button"
              type="button"
              disabled={busy}
              onClick={() => {
                setTitle(null);
                setPending(null);
                setReload((n) => n + 1);
              }}
            >
              {t('Cancel')}
            </button>}
          </div>
        </form>
      )}
      <WorkspaceDetails title={workspacePresentationCopy(locale)('projects')}>
        <Link className="v-action-link" to="/dashboard/learn">
          {roomCopy(locale).learning}
        </Link>
      </WorkspaceDetails>
      <div className="v-filter-bar">
        <label className="min-w-0 flex-1">
          <span className="sr-only">{t('Search projects')}</span>
          <input
            className="v-field"
            placeholder={t('Search projects')}
            disabled={restoring}
            value={search}
            maxLength={180}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          className="v-field !w-auto"
          aria-label={t('Project status')}
          disabled={restoring}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {['all', 'draft', 'in-progress', 'completed'].map((s) => (
            <option key={s} value={s}>
              {t(s)}
            </option>
          ))}
        </select>
      </div>
      <section className="v-card">
        <h2 className="mb-3 text-lg font-medium">{t('My projects')}</h2>
        {error && (
          <p role="status">
            {t('Projects could not be loaded.')}{' '}
            <button className="v-action-link" onClick={() => setReload((n) => n + 1)}>
              {t('Retry')}
            </button>
          </p>
        )}
        {!page && !error && (
          <p role="status" className="v-muted">
            {t('Loading projects…')}
          </p>
        )}
        {page?.items.length === 0 && (
          <div className="v-workspace-empty">
            <SpotIllustration subject="build" className="v-empty-illustration v-empty-illustration-square" />
            <p className="v-muted mt-2">
              {t(
                search || status !== 'all'
                  ? 'No matching projects.'
                  : 'Create a private project to start writing.',
              )}
            </p>
          </div>
        )}
        {!!page?.items.length && (
          <ul>
            {page.items.map((p) => (
              <li key={p.projectId} className="my-4">
                <Link
                  className="v-action-link break-words"
                  to={'?artifact=' + encodeURIComponent(p.projectId)}
                >
                  {p.title}
                </Link>
                <span className="v-muted ml-2">{t(p.status)}</span>
              </li>
            ))}
          </ul>
        )}
        {page?.next && (
          <button className="v-button" disabled={restoring || busy} onClick={more}>
            {t('Show more')}
          </button>
        )}
      </section>
    </div>
  );
}

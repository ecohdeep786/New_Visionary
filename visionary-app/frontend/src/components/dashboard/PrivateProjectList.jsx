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

export default function PrivateProjectList({ client, locale, open, initialPage }) {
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
    if (lock.current || !title.trim()) return;
    const cmd = pending ?? { key: crypto.randomUUID(), title: title.trim() };
    lock.current = true;
    setBusy(true);
    setPending(cmd);
    setCreateError(false);
    try {
      const project = await client.create(cmd.key, cmd.title);
      open(project.projectId);
    } catch (e) {
      setCreateError(true);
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
        <button
          className="v-button primary"
          disabled={restoring || title !== null}
          onClick={() => {
            setTitle('');
            setCreateError(false);
          }}
        >
          <Plus size={16} />
          {t('New project')}
        </button>
      </WorkspaceIntro>
      {title !== null && (
        <form className="v-card" onSubmit={create}>
          <label>
            {t('Project title')}
            <input
              autoFocus
              className="v-field mt-2"
              maxLength={180}
              disabled={busy || !!pending}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {createError && (
            <p role="status" className="v-notice">
              {t('The project could not be confirmed. Retry to check it.')}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <button className="v-button primary" disabled={busy || !title.trim()}>
              {t(pending ? 'Retry' : 'Create project')}
            </button>
            <button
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
            </button>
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

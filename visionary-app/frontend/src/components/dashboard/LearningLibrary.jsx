import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, ChevronRight, LibraryBig } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { appClient } from '@/api/appClient';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { createLearningClosure, listSavedLearning } from '@/services/connectedLearning';
import { createLearningLibrary } from '@/services/learningLibrary';
import './learning-library.css';

const read = createLearningLibrary(() => appClient.auth.currentProfile()?.id);
const sessions = createLearningClosure(() => appClient.auth.currentProfile()?.id);
const root = '/dashboard/learn/sources';
const headings = { stage: 'Stages', board: 'Boards', grade: 'Grades', source: 'Sources',
  subject: 'Subjects', book: 'Books', chapter: 'Chapters', topic: 'Topics' };

function address(node, after, edition) {
  const params = new URLSearchParams();
  if (node) params.set('node', node);
  if (after) params.set('after', after);
  if (edition) params.set('edition', edition);
  return root + (params.size ? '?' + params : '');
}

function languageName(locale, tag) {
  try { return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) || tag; }
  catch { return tag; }
}

export default function LearningLibrary() {
  const { user } = useAuth();
  const { data } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  return <LibraryContents key={user?.id} accountId={user?.id} locale={locale} />;
}

function LibraryContents({ accountId, locale }) {
  const { active, status, retry } = useConnectedWorkspace();
  const [params] = useSearchParams();
  const node = params.get('node'), after = params.get('after'), sessionId = params.get('session');
  const edition = params.get('edition');
  const savedAfter = params.get('savedAfter');
  const savedList = savedAfter ? root + '?savedAfter=' + encodeURIComponent(savedAfter) : root;
  const t = connectedSurfaceCopy(locale);
  const workspaceId = active?.id;
  const heading = useRef(null);
  const locationKey = JSON.stringify([node, after, edition, sessionId, savedAfter]);
  const previous = useRef(locationKey);
  const query = useQuery({
    queryKey: ['account', accountId, 'source-library', workspaceId, locale, node, after, edition],
    queryFn: () => read({ accountId, workspaceId, locale, node, after, edition }),
    enabled: !sessionId && status === 'ready' && Boolean(workspaceId),
    retry: false, gcTime: 0, staleTime: 0,
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    refetchInterval: q => q.state.data && !q.state.error ? 30000 : false,
  });
  useEffect(() => {
    if (previous.current !== locationKey) {
      previous.current = locationKey;
      heading.current?.focus();
    }
  }, [locationKey]);
  const ready = status === 'ready' && Boolean(workspaceId);
  const page = !sessionId && ready && query.isSuccess && !query.isPaused ? query.data : null;
  const trail = page?.trail || [];
  const selected = trail.at(-1);
  const parent = trail.at(-2);
  const pub = page?.publication;
  const code = query.error?.status;
  const denied = [401, 403, 409].includes(code);
  const withdrawn = code === 410;
  const missing = node && code === 404;
  const disabled = query.error?.code === 'library_unavailable';
  const changed = query.error?.code === 'edition_changed';
  const groups = Object.keys(headings).filter(kind => page?.items.some(item => item.kind === kind));
  const loading = status === 'loading' || ready && query.isPending && !query.isPaused;
  const unavailable = !loading && !page;
  const title = sessionId ? t('Saved source') : selected?.title || t('Learning library');
  const problem = !ready ? 'Your workspace could not be verified.' : query.isPaused ? 'Reconnect to check the library.'
    : changed ? 'This edition could not be verified. Choose the book again.'
    : disabled ? 'Published sources are not available here yet.' : denied ? 'This account cannot open this selection.' : withdrawn ? 'This source has been withdrawn.'
    : missing ? 'This selection could not be opened.' : 'The source catalogue is unavailable.';

  return <section className="learning-library" lang={locale} aria-labelledby="library-title">
    <nav aria-label={t('Library navigation')} className="library-path">
      <Link to={parent ? address(parent.id, null, ['book', 'chapter'].includes(parent.kind) ? edition : null) : sessionId ? savedList : node ? root : '/dashboard/learn'}>
        <ArrowLeft size={16} aria-hidden="true" />{parent?.title || t(node || sessionId ? 'Learning library' : 'Learning history')}
      </Link>
      {parent && <Link to={root}>{t('Learning library')}</Link>}
    </nav>
    <h1 id="library-title" ref={heading} tabIndex={-1}>{title}</h1>
    {sessionId ? <SavedSource key={locationKey} accountId={accountId} workspaceId={workspaceId} sessionId={sessionId} ready={ready} workspaceStatus={status} retryWorkspace={retry} listAddress={savedList} t={t} /> : <>
    {!node && ready && <SavedSessions key={workspaceId} accountId={accountId} workspaceId={workspaceId} after={savedAfter} locale={locale} t={t} />}
    {!node && <h2>{t('Published sources')}</h2>}
    {pub && <dl className="library-source">{[
      ['Publisher', pub.provider], ['Edition', pub.edition], ['Source language', languageName(locale, pub.language)],
    ].map(([term, value]) => <div key={term}><dt>{t(term)}</dt><dd>{value}</dd></div>)}</dl>}
    {loading && <p className="library-status" role="status">{t('Checking available sources…')}</p>}
    {disabled && ready && <p className="library-unavailable" role="status"><LibraryBig size={22} strokeWidth={1.5} aria-hidden="true" />{t(problem)}</p>}
    {unavailable && !disabled && <div className="library-state">
      <LibraryBig size={32} strokeWidth={1.5} aria-hidden="true" />
      <p role="status">{t(problem)}</p>
      {(missing || withdrawn || changed) ? <Link to={root}>{t('Browse library')}</Link>
        : <button type="button" aria-disabled={query.isFetching} onClick={() => {
          if (!query.isFetching) { if (ready) query.refetch(); else retry?.(); }
        }}>{t('Try again')}</button>}
    </div>}
    {groups.map(kind => <section key={kind} aria-labelledby={'library-' + kind}><h2 id={'library-' + kind}>{t(headings[kind])}</h2>
      <ul className="library-rows">{page.items.filter(item => item.kind === kind).map(item => <li key={item.id}>
        <Link to={address(item.id, null, item.editionKey || edition)}>
          {item.kind === 'book' && <BookOpen size={23} strokeWidth={1.5} aria-hidden="true" />}
          <span>{item.title}{item.publication && <small>{item.publication.edition} · {languageName(locale, item.publication.language)}</small>}</span><ChevronRight size={18} aria-hidden="true" />
        </Link>
      </li>)}</ul></section>)}
    {page && !groups.length && selected?.kind !== 'topic' && <div className="library-state">
      <LibraryBig size={32} strokeWidth={1.5} aria-hidden="true" />
      <p role="status">{t(node ? 'No published material in this selection.' : 'No published sources are available in this workspace.')}</p>
    </div>}
    {(page?.next || (page && after)) && <nav className="library-pagination" aria-label={t('Library pages')}>
      {after && <Link to={address(node, null, edition)}>{t('First page')}</Link>}
      {page.next && <Link to={address(node, page.next, edition)}>{t('Next page')}</Link>}
    </nav>}
    </>}
  </section>;
}

function SavedSessions({ accountId, workspaceId, after, locale, t }) {
  const query = useQuery({
    queryKey: ['account', accountId, 'library-sessions', workspaceId, after],
    queryFn: async () => {
      const current = () => appClient.auth.currentProfile()?.id === accountId;
      if (!current()) throw new Error('Account changed');
      const page = await listSavedLearning(accountId, { workspaceId, after });
      if (!current()) throw new Error('Account changed');
      return page;
    },
    gcTime: 0, retry: false, refetchOnMount: 'always', refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const items = query.isSuccess && !query.isPaused ? query.data.items : [];
  return <section aria-labelledby="library-saved"><h2 id="library-saved">{t('Your saved sessions')}</h2>
    {query.isPaused || query.isError ? <p role="status">{t('Saved sessions could not be checked.')} <button className="library-inline" type="button" onClick={() => query.refetch()}>{t('Try again')}</button></p>
      : query.isPending ? <p role="status">{t('Checking your saved sessions…')}</p>
      : !items.length && <p className="library-status">{t(after ? 'No saved sessions on this page.' : 'No saved sessions in this workspace yet.')}</p>}
    {items.length > 0 && <ul className="library-rows">{items.map(row => <li key={row.id}>
      <Link to={root + '?' + new URLSearchParams(after ? { session: row.id, savedAfter: after } : { session: row.id })}><BookOpen size={22} aria-hidden="true" />
        <span>{row.concept}<small><time dateTime={row.updatedAt}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(row.updatedAt))}</time></small></span>
        <ChevronRight size={18} aria-hidden="true" /></Link>
    </li>)}</ul>}
    {(after || query.isSuccess && query.data.nextCursor) && <nav className="library-pagination" aria-label={t('Saved session pages')}>
      {after && <Link to={root}>{t('First page')}</Link>}
      {query.isSuccess && query.data.nextCursor && <Link to={root + '?savedAfter=' + encodeURIComponent(query.data.nextCursor)}>{t('Next page')}</Link>}
    </nav>}
  </section>;
}

function SavedSource({ accountId, workspaceId, sessionId, ready, workspaceStatus, retryWorkspace, listAddress, t }) {
  const focusAfterRetry = useRef(false);
  const resultFocus = useRef(null);
  const query = useQuery({
    queryKey: ['account', accountId, 'saved-source', workspaceId, sessionId],
    queryFn: () => sessions.source(accountId, sessionId, workspaceId),
    enabled: ready, gcTime: 0, retry: false, refetchOnMount: 'always',
    refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const workspaceFailed = workspaceStatus === 'unavailable';
  const error = query.error;
  const canRetry = workspaceFailed || error?.status >= 500 || error?.status === 408 ||
    error instanceof TypeError || error?.name === 'TimeoutError';

  useEffect(() => {
    if (!focusAfterRetry.current || !resultFocus.current || query.isFetching || workspaceStatus === 'loading') return;
    focusAfterRetry.current = false;
    if (document.activeElement === document.body) resultFocus.current.focus();
  }, [query.fetchStatus, query.status, workspaceStatus]);

  if (query.isPaused) return <p className="library-status" role="status">{t('Reconnect to open this saved source.')}</p>;
  if (workspaceFailed || ready && query.isError) {
    if (!canRetry) return <p role="status">{t('This saved source could not be opened.')} <Link ref={resultFocus} className="library-inline" to={listAddress}>{t('Browse library')}</Link></p>;
    return <div className="library-state">
      <p role="status">{t(workspaceFailed ? 'Your workspace could not be verified.' : 'The saved source is temporarily unavailable.')}</p>
      <button type="button" ref={resultFocus} aria-disabled={query.isFetching} onClick={() => {
        if (query.isFetching) return;
        focusAfterRetry.current = true;
        if (workspaceFailed) retryWorkspace(); else query.refetch();
      }}>{t('Try again')}</button>
    </div>;
  }
  if (!ready || query.isPending) return <p className="library-status" role="status">{t(ready ? 'Opening saved source…' : 'Checking your workspaces…')}</p>;
  const record = query.data;
  return <section><h2 tabIndex={-1} ref={resultFocus}>{record.conceptId}</h2><p className="library-status">{t('Source recorded with this session.')}</p>
    <dl className="library-source">{[['Provider', record.provider], ['Source reference', record.sourceId], ['Version', record.sourceVersion]].map(([term, value]) =>
      <div key={term}><dt>{t(term)}</dt><dd>{value}</dd></div>)}</dl></section>;
}

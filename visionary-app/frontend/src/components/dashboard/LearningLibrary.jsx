import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bookmark, BookOpen, ChevronRight, LibraryBig } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { createLearningClosure, listSavedLearning } from '@/services/connectedLearning';
import { useLearningLibrary } from '@/hooks/useLearningLibrary';
import { createReadingPositionClient, sameReadingPosition } from '@/services/learningLibrary';
import ProductAction from '@/components/ui/ProductAction';
import './learning-library.css';

const sessions = createLearningClosure(() => firebaseAuth.currentProfile()?.id);
const readings = createReadingPositionClient(() => firebaseAuth.currentProfile()?.id);
const ReactMarkdown = lazy(() => import('react-markdown'));
const root = '/dashboard/learn/sources';
const exploreRoot = '/dashboard/explore';
const headings = { stage: 'Stages', board: 'Boards', grade: 'Grades', source: 'Sources',
  subject: 'Subjects', book: 'Books', chapter: 'Chapters', topic: 'Topics' };

function address(node, after, edition, readingAfter, base = root) {
  const params = new URLSearchParams();
  if (node) params.set('node', node);
  if (after) params.set('after', after);
  if (edition) params.set('edition', edition);
  if (readingAfter) params.set('readingAfter', readingAfter);
  return base + (params.size ? '?' + params : '');
}

function languageName(locale, tag) {
  try { return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) || tag; }
  catch { return tag; }
}

export default function LearningLibrary({ explore = false }) {
  const { account } = useAuth();
  const { data } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  return <LibraryContents key={account?.id} accountId={account?.id} locale={locale} explore={explore} />;
}

function LibraryContents({ accountId, locale, explore }) {
  const { active, status, retry } = useConnectedWorkspace();
  const [params] = useSearchParams();
  const after = params.get('after');
  const node = explore ? null : params.get('node');
  const sessionId = explore ? null : params.get('session');
  const edition = explore ? null : params.get('edition');
  const readingAfter = explore ? null : params.get('readingAfter');
  const resumeReading = !explore && params.get('resumeReading') === '1';
  const savedAfter = explore ? null : params.get('savedAfter');
  const paginationRoot = explore ? exploreRoot : root;
  const savedList = savedAfter ? root + '?savedAfter=' + encodeURIComponent(savedAfter) : root;
  const t = connectedSurfaceCopy(locale);
  const workspaceId = active?.id;
  const heading = useRef(null);
  const locationKey = JSON.stringify([node, after, edition, readingAfter, sessionId, savedAfter]);
  const previous = useRef(locationKey);
  const query = useLearningLibrary({accountId, workspaceId, locale, node, after, edition, readingAfter, enabled: !sessionId && status === 'ready'});
  useEffect(() => {
    if (previous.current !== locationKey) {
      previous.current = locationKey;
      heading.current?.focus();
    }
  }, [locationKey]);
  const ready = status === 'ready' && Boolean(workspaceId);
  const page = !sessionId && ready && query.isSuccess && query.fetchStatus === 'idle' ? query.data : null;
  const section = useRef(null);
  const lastLayout = useRef(null);
  const lastFocus = useRef(null);
  const restoring = useRef(false);
  const scope = JSON.stringify([accountId, workspaceId, locale, locationKey]);
  const rechecking = !page && query.isFetching && lastLayout.current?.scope === scope;
  useLayoutEffect(() => {
    const main = section.current.closest('main') || document.scrollingElement;
    const saved = lastLayout.current;
    if (rechecking) {
      restoring.current = true;
      const stop = () => { saved.keepPosition = false; };
      const keep = () => { if (saved.keepPosition) main.scrollTop = saved.top; };
      keep();
      const frame = requestAnimationFrame(keep);
      const events = ['wheel','touchstart','pointerdown','keydown','focusin'];
      for (const type of events) document.addEventListener(type,stop,{capture:true,passive:true});
      return () => {
        cancelAnimationFrame(frame);
        for (const type of events) document.removeEventListener(type,stop,true);
      };
    }
    if (query.isFetching || status === 'loading') return;
    const previousReading = saved?.scope === scope && saved.keepPosition && saved.passageId && page;
    const differentReading = previousReading && saved.passageId !== page.reading?.passage?.id;
    if (differentReading) main.scrollTop = 0;
    else if (restoring.current && previousReading) main.scrollTop = saved.top;
    if (differentReading && (document.activeElement === document.body || section.current.contains(document.activeElement))) {
      (section.current.querySelector('.library-passage h2') || heading.current)?.focus();
    } else if (restoring.current && saved?.keepPosition !== false && lastFocus.current?.scope === scope && document.activeElement === document.body) {
      const href = lastFocus.current.href;
      const link = href && Array.from(section.current.querySelectorAll('a[href]')).find(a => a.href === href);
      const target = page ? link || heading.current : section.current.querySelector('.library-state :is(button,a)');
      target?.focus({preventScroll: Boolean(link)});
    }
    restoring.current = false;
    if (!page) { lastLayout.current = null; return; }
    const layout = {scope, passageId:page.reading?.passage?.id, top:main.scrollTop, keepPosition:true, height:0};
    lastLayout.current = layout;
    const measure = () => { layout.height = section.current.getBoundingClientRect().height; };
    const remember = () => { layout.top = main.scrollTop; };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(section.current);
    main.addEventListener('scroll',remember,{passive:true});
    return () => { observer.disconnect(); main.removeEventListener('scroll',remember); };
  }, [page, rechecking, query.isFetching, scope, status]);
  const trail = page?.trail || [];
  const selected = trail.at(-1);
  const bookmarkScope = { accountId, workspaceId, locale };
  const bookmarkKey = ['account', accountId, 'library-position', workspaceId, locale];
  const bookmark = useQuery({
    queryKey: bookmarkKey, queryFn: ({signal}) => readings.read(bookmarkScope, signal),
    enabled: ready && !explore && !sessionId && (!node || query.data?.trail.at(-1)?.kind === 'topic'),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
    refetchInterval: query => query.state.data?.status === 'saved' && !query.state.error ? 30_000 : false,
  });
  const parent = trail.at(-2);
  const back = parent ? address(parent.id, null, ['book','chapter'].includes(parent.kind) ? edition : null)
    : sessionId ? savedList : node ? root : '/dashboard/learn';
  const pub = page?.publication;
  const code = query.error?.status;
  const denied = [401, 403, 409].includes(code);
  const withdrawn = code === 410;
  const missing = node && code === 404;
  const disabled = query.error?.code === 'library_unavailable';
  const changed = query.error?.code === 'edition_changed';
  const groups = Object.keys(headings).filter(kind => page?.items.some(item => item.kind === kind));
  const loading = status === 'loading' || ready && !query.isPaused && (query.isPending || query.isFetching);
  const unavailable = !loading && !page;
  const title = sessionId ? t('Saved source') : selected?.title || t(explore ? 'Explore' : 'Learning library');
  const problem = !ready ? 'Your workspace could not be verified.' : query.isPaused ? 'Reconnect to check the library.'
    : changed ? 'This edition could not be verified. Choose the book again.'
    : disabled ? 'Published sources are not available here yet.' : denied ? 'This account cannot open this selection.' : withdrawn ? 'This source has been withdrawn.'
    : missing ? 'This selection could not be opened.' : 'The source catalogue is unavailable.';

  return <section className="learning-library" lang={locale} aria-labelledby="library-title" ref={section}
    style={rechecking ? {minHeight:lastLayout.current.height} : undefined}
    onFocusCapture={event => { lastFocus.current = {scope, href:event.target.closest('a[href]')?.href}; }}>
    <nav aria-label={t('Library navigation')} className="library-path">
      <Link key={back} lang={parent && ['book','chapter'].includes(parent.kind) ? pub?.language : locale} to={back}>
        <ArrowLeft size={16} aria-hidden="true" />{parent?.title || t(node || sessionId ? 'Learning library' : 'Learn')}
      </Link>
      {parent && <Link key={root} to={root}>{t('Learning library')}</Link>}
    </nav>
    <h1 id="library-title" lang={pub?.language || locale} ref={heading} tabIndex={-1}>{title}</h1>
    {explore && <div className="library-explore-intro">
      <p className="v-muted">{t('Choose a stage to browse curriculum sources in this workspace.')}</p>
      <ProductAction to={root}>{t('Learning library')}</ProductAction>
    </div>}
    {sessionId ? <SavedSource key={locationKey} accountId={accountId} workspaceId={workspaceId} sessionId={sessionId} ready={ready} workspaceStatus={status} retryWorkspace={retry} listAddress={savedList} t={t} /> : <>
    {!explore && !node && ready && <SavedReading bookmark={bookmark} t={t} />}
    {!explore && !node && ready && <SavedSessions key={workspaceId} accountId={accountId} workspaceId={workspaceId} after={savedAfter} locale={locale} t={t} />}
    {!explore && !node && <h2>{t('Published sources')}</h2>}
    {pub && <dl className="library-source">{[
      ['Publisher', pub.provider], ['Edition', pub.edition], ...(pub.version ? [['Source version', pub.version]] : []), ['Source language', languageName(locale, pub.language)],
    ].map(([term, value]) => <div key={term}><dt>{t(term)}</dt><dd>{value}</dd></div>)}</dl>}
    {loading && (!page ? <WorkspaceSkeleton label={t('Checking available sources…')} />
      : <span className="sr-only" role="status">{t('Checking available sources…')}</span>)}
    {disabled && ready && <p className="library-unavailable" role="status"><LibraryBig size={22} strokeWidth={1.5} aria-hidden="true" />{t(problem)}</p>}
    {unavailable && !disabled && <div className="library-state">
      <LibraryBig size={32} strokeWidth={1.5} aria-hidden="true" />
      <p role="status">{t(problem)}</p>
      {(missing || withdrawn || changed) ? <Link to={root}>{t('Browse library')}</Link>
        : <button type="button" aria-disabled={query.isFetching} onClick={() => {
          if (!query.isFetching) { restoring.current = true; if (ready) query.refetch(); else retry?.(); }
        }}>{t('Try again')}</button>}
    </div>}
    {groups.map(kind => <section key={kind} aria-labelledby={'library-' + kind}><h2 id={'library-' + kind}>{t(headings[kind])}</h2>
      <ul className="library-rows">{page.items.filter(item => item.kind === kind).map(item => <li key={item.id}>
        <Link to={address(item.id, null, item.editionKey || edition)}>
          {item.kind === 'book' && <BookOpen size={23} strokeWidth={1.5} aria-hidden="true" />}
          <span><span lang={item.publication?.language || pub?.language}>{item.title}</span>{item.publication && <small>
            {[item.publication.provider, item.publication.edition, item.publication.version && t('Source version') + ' ' + item.publication.version,
              languageName(locale, item.publication.language)].filter(Boolean).join(' · ')}
          </small>}</span><ChevronRight size={18} aria-hidden="true" />
        </Link>
      </li>)}</ul></section>)}
    <TopicReading key={JSON.stringify([workspaceId, locale, node, edition, readingAfter, resumeReading])}
      visible={selected?.kind === 'topic'} reading={selected?.kind === 'topic' ? page.reading : null}
      node={node} edition={edition} locale={locale} t={t} bookmark={bookmark}
      bookmarkScope={bookmarkScope} bookmarkKey={bookmarkKey} resumeReading={resumeReading} />
    {page && !page.checking && !groups.length && selected?.kind !== 'topic' && <div className="library-state">
      <LibraryBig size={32} strokeWidth={1.5} aria-hidden="true" />
      <p role="status">{t(after ? 'No more published sources on this page.' : node ? 'No published material in this selection.' : 'No published sources are available in this workspace.')}</p>
    </div>}
    {(page?.next || (page && after)) && <nav className="library-pagination" aria-label={t('Library pages')}>
      {after && <Link to={address(node, null, edition, null, paginationRoot)}>{t('First page')}</Link>}
      {page.next && <Link to={address(node, page.next, edition, null, paginationRoot)}>{t(page.checking ? 'Continue checking sources' : 'Next page')}</Link>}
    </nav>}
    </>}
  </section>;
}

function SavedReading({ bookmark, t }) {
  const confirmed = bookmark.isSuccess && bookmark.fetchStatus === 'idle' ? bookmark.data : null;
  if (confirmed?.status === 'saved') {
    const { position, title } = bookmark.data;
    return <section className="library-bookmark" aria-labelledby="library-bookmark-title">
      <h2 id="library-bookmark-title">{t('Continue reading')}</h2>
      <p>{title}</p>
      <ProductAction to={address(position.node, null, position.edition, position.readingAfter) + '&resumeReading=1'} variant="primary">
        {t('Open saved passage')}
      </ProductAction>
    </section>;
  }
  if (confirmed?.status === 'unavailable') {
    return <p className="library-status" role="status">{t('Your saved passage is no longer available.')}</p>;
  }
  if (bookmark.isPaused || bookmark.isError && bookmark.error?.status !== 404) return <div className="library-bookmark">
    <p role="status">{t('Your saved reading could not be checked.')}</p>
    <ProductAction onClick={() => bookmark.refetch()} busy={bookmark.isFetching}>{t('Try saved reading again')}</ProductAction>
  </div>;
  return null;
}

function readingBlocks(article) {
  const blocks = new Map();
  for (const element of article.querySelectorAll('[data-reading-line]')) {
    const line = Number(element.dataset.readingLine);
    if (!blocks.has(line)) blocks.set(line, element);
  }
  return blocks;
}

function readingLine(article, toolbar) {
  const main = article.closest('main') || document.scrollingElement;
  return { main, line: main.getBoundingClientRect().top + toolbar.getBoundingClientRect().height };
}

function ReadingToolbar({ article, reading, node, edition, bookmark, bookmarkScope, bookmarkKey, resumeReading, t }) {
  const cache = useQueryClient();
  const toolbar = useRef(null);
  const previous = useRef(null);
  const pending = useRef(null);
  const restored = useRef(false);
  const savedRevision = useRef(null);
  const [saveState, setSaveState] = useState('idle');
  const passageId = reading?.passage?.id;
  const confirmed = bookmark.isSuccess && bookmark.fetchStatus === 'idle' ? bookmark.data : null;
  const saved = confirmed?.position;
  const applies = passageId && saved?.node === node && saved.edition === edition &&
    saved.readingAfter === reading.after && saved.passageId === passageId;

  useEffect(() => () => previous.current?.abort(), []);
  useLayoutEffect(() => {
    if (!resumeReading || !applies || restored.current) return;
    const element = article.current;
    if (!element || !toolbar.current) return;
    const restore = () => {
      if (element.querySelector('.library-markdown [role="status"]')) return;
      const blocks = readingBlocks(element);
      const sourceLine = [...blocks.keys()].filter(line => line <= saved.line).sort((a, b) => b - a)[0];
      const block = blocks.get(sourceLine);
      if (!block) return;
      const { main, line } = readingLine(element, toolbar.current);
      const rect = block.getBoundingClientRect();
      main.scrollTop += rect.top - line + rect.height * saved.fraction / 10_000;
      restored.current = true;
      observer.disconnect();
    };
    const observer = new MutationObserver(restore);
    observer.observe(element, { childList: true, subtree: true });
    const frame = requestAnimationFrame(restore);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [applies, article, resumeReading, saved]);

  async function save() {
    if (!passageId || !confirmed || previous.current || !article.current || !toolbar.current) return;
    const { line } = readingLine(article.current, toolbar.current);
    const blocks = [...readingBlocks(article.current)];
    const anchor = blocks.find(([, block]) => block.getBoundingClientRect().bottom > line) ?? blocks.at(-1);
    if (!anchor) return;
    const [sourceLine, block] = anchor;
    const rect = block.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(10_000, Math.round((line - rect.top) / Math.max(1, rect.height) * 10_000)));
    const command = pending.current ?? { commandId: crypto.randomUUID(), expectedRevision: confirmed.revision,
      position: { node, edition, readingAfter: reading.after, passageId, line: sourceLine, fraction } };
    const controller = new AbortController();
    previous.current = controller;
    pending.current = command;
    setSaveState('saving');
    let receiptReceived = false;
    try {
      const receipt = await readings.save(bookmarkScope, command, controller.signal);
      receiptReceived = true;
      const latest = await readings.read(bookmarkScope, controller.signal);
      await cache.cancelQueries({ queryKey: bookmarkKey, exact: true });
      if (controller.signal.aborted) return;
      const cached = cache.getQueryState(bookmarkKey);
      if ([401, 403, 404, 409].includes(cached?.error?.status)) throw cached.error;
      const current = cached?.data?.revision > latest.revision ||
        cached?.data?.revision === latest.revision && cached.data.status === 'unavailable' ? cached.data : latest;
      if (current === latest) cache.setQueryData(bookmarkKey, current);
      pending.current = null;
      if (current.revision === receipt.revision && sameReadingPosition(current.position, receipt.position)) {
        savedRevision.current = current.revision;
        setSaveState('saved');
      } else setSaveState('conflict');
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status === 409 || [401, 403, 404, 412].includes(error.status)) {
        pending.current = null;
        setSaveState(error.status === 409 && !receiptReceived ? 'conflict' : 'unavailable');
        bookmark.refetch();
      } else setSaveState('retry');
    } finally {
      previous.current = null;
    }
  }

  if (!passageId || !confirmed && bookmark.error?.status === 404) return null;
  if (!confirmed && (bookmark.isError || bookmark.isPaused)) return <div className="library-reading-toolbar" ref={toolbar}>
    <span role="status">{t('Your saved reading could not be checked.')}</span>
    <ProductAction onClick={() => bookmark.refetch()} busy={bookmark.isFetching && !bookmark.isPaused}>
      {t('Try saved reading again')}
    </ProductAction>
  </div>;
  const status = saveState === 'saved' && (confirmed?.revision !== savedRevision.current || !applies) ? 'idle' : saveState;
  return <div className="library-reading-toolbar" ref={toolbar}>
    <ProductAction onClick={save} busy={saveState === 'saving'} disabled={!confirmed}>
      <Bookmark size={17} aria-hidden="true" />{t(saveState === 'retry' ? 'Retry reading save' : 'Save reading position')}
    </ProductAction>
    <span className="v-muted text-sm" role="status">{t({
      saved: 'Reading position saved to your account.',
      conflict: 'Your reading position changed. Save again to use this position.',
      unavailable: 'This reading position could not be saved.',
      retry: 'The reading save could not be confirmed. You can retry.',
    }[status] ?? '')}</span>
  </div>;
}

// A reviewed excerpt can contain Markdown. Render its text semantics without
// fetching external images or directing a student to an unreviewed destination.
const readingElement = Tag => function ReadingElement({node, children, ...props}) {
  return <Tag {...props} data-reading-line={node?.position?.start.line}>{children}</Tag>;
};
const sectionHeading = readingElement('h3');
const markdownElements = {h1:sectionHeading,h2:sectionHeading,h3:sectionHeading,h4:sectionHeading,h5:sectionHeading,h6:sectionHeading,
  p:readingElement('p'), li:readingElement('li'), pre:readingElement('pre'), blockquote:readingElement('blockquote'),
  td:readingElement('td'), a:({children}) => <span>{children}</span>, img:({alt}) => alt || null};

function TopicReading({ visible, reading, node, edition, locale, t, bookmark, bookmarkScope, bookmarkKey, resumeReading }) {
  const article = useRef(null);
  const passage = reading?.passage;
  const firstHeading = passage?.contentType === 'text/markdown' && /^#{1,6}[ \t]+([^\n]+)/.exec(passage.text)?.[1].trim();
  return <div className="library-reading" hidden={!visible}>
    <ReadingToolbar article={article} reading={reading} node={node} edition={edition} bookmark={bookmark}
      bookmarkScope={bookmarkScope} bookmarkKey={bookmarkKey} resumeReading={resumeReading} t={t} />
    {passage ?
      <article ref={article} className="library-passage" lang={passage.language}>
      <h2 tabIndex={-1} data-reading-line="0">{passage.title}</h2>
      {passage.contentType === 'text/markdown'
        ? <div className="library-markdown"><Suspense fallback={<WorkspaceSkeleton label={t('Opening passage…')} variant="compact" />}>
          <ReactMarkdown components={markdownElements}>{passage.text}</ReactMarkdown>
        </Suspense></div>
        : <p data-reading-line="1">{passage.text}</p>}
      {passage.section && passage.section !== firstHeading && <footer><span lang={locale}>{t('Source section')}</span> · {passage.section}</footer>}
    </article> : <p className="library-status" role="status">{t(!reading ? 'Reading is unavailable.' :
      reading.next ? 'More passages remain to check.' : reading.after ? 'No further reviewed passages.' :
      'No reviewed passage is available for this topic yet.')}</p>}
    {(reading?.after || reading?.next) && <nav className="library-pagination" aria-label={t('Reading navigation')}>
      {reading.after && <Link to={address(node, null, edition)}>{t('First passage')}</Link>}
      {reading.next && <Link to={address(node, null, edition, reading.next)}>{t(passage ? 'Next passage' : 'Continue checking passages')}</Link>}
    </nav>}
  </div>;
}

function SavedSessions({ accountId, workspaceId, after, locale, t }) {
  const query = useQuery({
    queryKey: ['account', accountId, 'library-sessions', workspaceId, after],
    queryFn: async () => {
      const current = () => firebaseAuth.currentProfile()?.id === accountId;
      if (!current()) throw new Error('Account changed');
      const page = await listSavedLearning(accountId, { workspaceId, after });
      if (!current()) throw new Error('Account changed');
      return page;
    },
    gcTime: 0, retry: false, refetchOnMount: 'always', refetchOnWindowFocus: 'always', refetchOnReconnect: 'always',
  });
  const verified = query.isSuccess && query.fetchStatus === 'idle';
  const items = verified ? query.data.items : [];
  return <section aria-labelledby="library-saved"><h2 id="library-saved">{t('Your saved sessions')}</h2>
    {query.isPaused || query.isError ? <p role="status">{t('Saved sessions could not be checked.')} <button className="library-inline" type="button" onClick={() => query.refetch()}>{t('Try again')}</button></p>
      : query.isPending || query.isFetching ? <WorkspaceSkeleton label={t('Checking your saved sessions…')} variant="compact" />
      : !items.length && <p className="library-status">{t(after ? 'No saved sessions on this page.' : 'No saved sessions in this workspace yet.')}</p>}
    {items.length > 0 && <ul className="library-rows">{items.map(row => <li key={row.id}>
      <Link to={root + '?' + new URLSearchParams(after ? { session: row.id, savedAfter: after } : { session: row.id })}><BookOpen size={22} aria-hidden="true" />
        <span>{row.concept}<small><time dateTime={row.updatedAt}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(row.updatedAt))}</time></small></span>
        <ChevronRight size={18} aria-hidden="true" /></Link>
    </li>)}</ul>}
    {(after || verified && query.data.nextCursor) && <nav className="library-pagination" aria-label={t('Saved session pages')}>
      {after && <Link to={root}>{t('First page')}</Link>}
      {verified && query.data.nextCursor && <Link to={root + '?savedAfter=' + encodeURIComponent(query.data.nextCursor)}>{t('Next page')}</Link>}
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
  if (!ready || query.isPending || query.isFetching) return <WorkspaceSkeleton label={t(ready ? 'Opening saved source…' : 'Checking your workspaces…')} />;
  const record = query.data;
  return <section><h2 tabIndex={-1} ref={resultFocus}>{record.conceptId}</h2><p className="library-status">{t('Source recorded with this session.')}</p>
    <dl className="library-source">{[['Provider', record.provider], ['Source reference', record.sourceId], ['Version', record.sourceVersion]].map(([term, value]) =>
      <div key={term}><dt>{t(term)}</dt><dd>{value}</dd></div>)}</dl></section>;
}

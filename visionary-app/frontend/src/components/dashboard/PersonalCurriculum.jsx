import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { useSubjectProgress } from '@/hooks/useSubjectProgress';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import { lessonCopy } from '@/lib/visualLesson';
import { SubjectProgress } from './SubjectProgress';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Bookmark, BookOpen, MessageCircle, Play, ChevronLeft, ChevronRight, LibraryBig } from 'lucide-react';
import { notesFor } from '@/lib/chapterNotes';
import { ExamplePrint } from './ExampleDiagram';
import StudyExample from './StudyExample';
import { studyArt } from '@/lib/studyArt';
import { dateLocale } from '@/lib/datetime';
import { curriculumAskLink, examplePath } from '@/lib/curriculumLinks';
import { exampleContent, exampleFor, exampleCopy, subjectExample } from '@/lib/chapterExamples';
import CourseArtwork from '@/components/ui/CourseArtwork';
import ChapterPlate from '@/components/ui/ChapterPlate';
import { hasPrintedNumber, matchingRows, savedInBook } from '@/lib/courseOutline';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createPersonalCurriculum, needsReadingSupport } from '@/services/personalCurriculum';
import ReadingPlaceHelp from './ReadingPlaceHelp';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { useCurriculumOutline, useCurriculumProgress } from '@/hooks/useCurriculumProgress';
import { personalCurriculumCopy } from '@/lib/personalCurriculumCopy';
import PublishedChapterTopics from '@/components/dashboard/PublishedChapterTopics';
import RequestReference from '@/components/ui/RequestReference';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { SearchField } from '@/components/ui/WorkspaceFeedback';
import './personal-curriculum.css';
import './course-reader.css';

/* Reference basis: Apple HIG Navigation and Search /path-controls — explicit ancestry;
 * /outline-views and /split-views — keep a selected chapter in view when space allows;
 * /layout — progressive disclosure and adaptable rows; /writing — specific, calm
 * status language; /accessibility — keyboard-only operation, visible focus,
 * scalable text, reduced motion and 44px controls. Principles only; no Apple assets,
 * branding or interaction code copied. */
const address = id => id ? `/dashboard/learn?node=${encodeURIComponent(id)}` : '/dashboard/learn';
const plural = { subject: 'books', book: 'chapters', chapter: 'topics', topic: 'concepts', concept: 'concepts' };
const singular = { subject: 'book', book: 'chapter', chapter: 'topic', topic: 'concept', concept: 'concept' };
const levelTitles = { subject: 'Books', book: 'Chapters', chapter: 'Topics', topic: 'Concepts', concept: 'Concepts' };
const kindTitles = { subject: 'Subject', book: 'Book', chapter: 'Chapter', topic: 'Topic', concept: 'Concept' };
// The published sources name what they are; the action never claims a textbook
// when the verified document is the board's syllabus.
const sourceNouns = { syllabus: 'syllabus', textbook: 'textbook', 'exam-notification': 'exam notification' };
const learnable = ['chapter', 'topic', 'concept'];

function languageName(locale, tag) {
  try { return new Intl.DisplayNames([locale], { type: 'language' }).of(tag) || tag; }
  catch { return tag; }
}
function sourceDate(locale, value) {
  try { return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00.000Z`)); }
  catch { return value; }
}
function openedDate(locale, value) {
  try { return new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium' }).format(new Date(value)); }
  catch { return value; }
}

function SourceFacts({ source, release, locale, t, book, onNavigate }) {
  if (!source) return null;
  return <details className="pc-source">
    <summary>{t('Verified source')}</summary>
    {book && <Link className="course-book-link" to={address(book.id)} onClick={onNavigate}>
      <BookOpen size={18} aria-hidden="true" /> <span lang={source.medium}>{book.title}</span><ChevronRight size={16} aria-hidden="true" />
    </Link>}
    <dl>
      <div><dt>{t('Provider')}</dt><dd>{source.provider}</dd></div>
      <div><dt>{t('Source version')}</dt><dd>{source.version}</dd></div>
      <div><dt>{t('Source language')}</dt><dd>{languageName(locale, source.medium)}</dd></div>
      <div><dt>{t('Verified on')}</dt><dd><time dateTime={source.verifiedOn}>{sourceDate(locale, source.verifiedOn)}</time></dd></div>
      <div><dt>{t('Official source')}</dt><dd><a href={source.officialUrl} target="_blank" rel="noopener noreferrer">{t('View official source')}<span className="sr-only"> {t('Opens in a new tab')}</span></a></dd></div>
      {release && <div><dt>{t('Curriculum release')}</dt><dd>{release.academicYear} · {t('Revision {revision}', { revision: release.revision })}</dd></div>}
    </dl>
    <p className="pc-source-note">{t('Outline references and normalized titles organize the cited source. They are not official assessment identifiers.')}</p>
  </details>;
}

// The primary read and the related book can finish on different revisions.
// Never combine their rows unless the server confirms the same ancestry and edition.
function matchingBook(outline, book, bookId) {
  if (book?.node?.kind !== 'book' || book.node.id !== bookId ||
      book.workspaceId !== outline.workspaceId || book.uid !== outline.uid || book.release.medium !== outline.release.medium ||
      book.release.id !== outline.release.id || book.release.manifestDigest !== outline.release.manifestDigest ||
      book.trail[0].id !== outline.trail[0].id) return false;
  return outline.node.kind === 'subject'
    ? outline.children.length === 1 && outline.children[0].id === bookId
    : outline.node.kind === 'chapter' && outline.trail[1]?.id === bookId &&
      book.children.some(chapter => chapter.id === outline.node.id);
}

function OutlineFilter({ value, onChange, locale, subjects, count }) {
  const t = personalCurriculumCopy(locale);
  const label = t(subjects ? 'Find a subject' : 'Find a chapter');
  return <SearchField className="outline-search" value={value} label={label}
    onValueChange={onChange} clearLabel={t('Clear search')} inputProps={{ autoComplete: 'off' }}>
    <span className="sr-only" role="status">{value.trim() && t(count === 1 ? '1 result' : '{count} results', {count})}</span>
  </SearchField>;
}

function ChapterRows({ rows, subject, headingId, locale, filter, current, ...props }) {
  const t = personalCurriculumCopy(locale);
  const searchable = rows.length > 5;
  const matches = searchable ? matchingRows(rows, filter.value) : rows;
  return <>
    <header className="contents-toolbar">
      <h2 id={headingId}>{t('Chapters')}</h2>
      {searchable && <OutlineFilter {...filter} locale={locale} count={matches.length} />}
    </header>
    {rows.length > 0 && (matches.length ? <OutlineRows {...props} current={current} locale={locale} rows={matches}
      bookRows={rows} subject={subject} /> : <p className="outline-empty">{t('No matching chapters')}</p>)}
  </>;
}

function OutlineRows({ rows, bookRows, subject, medium, locale, description, current, saved, onNavigate }) {
  const t = personalCurriculumCopy(locale);
  const {summary} = useExploreChecks();
  const [hydrated, ready] = useState(false);
  useEffect(()=>ready(true),[]);
  const completed = new Set(hydrated ? summary.attempts.filter(item=>item.correct).map(item=>item.nodeId) : []);
  const numbered = bookRows && hasPrintedNumber(bookRows);
  const sharedSection = !current && rows.length > 1 && rows[0].kind === 'chapter' && rows[0].sourceSection &&
    rows.every(row => row.sourceSection === rows[0].sourceSection) ? rows[0].sourceSection : null;
  return <>
    <ul className="pc-rows" data-chapters={bookRows ? 'true' : undefined}>
      {rows.map((item, index) => {
        const here = item.id === current;
        const detail = description?.(item, Boolean(sharedSection || bookRows));
        return <li key={item.id}>
          <Link to={address(item.id)} lang={medium || locale} aria-current={here ? 'page' : undefined}
            data-saved={saved?.nodeId === item.id || undefined} data-kind={item.kind}
            onClick={onNavigate} data-outline-ref={item.pointNumber ? 'true' : undefined}>
            {bookRows && <ChapterPlate subject={subject} title={item.title}
              number={numbered ? null : bookRows === rows ? index + 1 : bookRows.indexOf(item) + 1} />}
            {!bookRows && item.pointNumber && <span className="pc-row-ref" aria-hidden="true">{item.pointNumber}</span>}
            <span className="pc-item-copy">
              <strong>{item.title}</strong>
              {detail && <span lang={locale} className="pc-meta">{detail}</span>}
              {completed.has(item.id) && <span className="pc-meta" lang={locale}>{lessonCopy(locale)('Self-check complete')}</span>}
              {bookRows && !sharedSection && !current && item.sourceSection && <span className="sr-only">{item.sourceSection}</span>}
              {item.pointNumber && <span lang={locale} className="sr-only">{t('Derived outline reference: {number}', { number: item.pointNumber })}</span>}
              {saved?.nodeId === item.id && <span lang={locale} className="pc-bookmark">
                <Bookmark className="shrink-0" size={15} strokeWidth={1.75} aria-hidden="true" />{t('Saved place')}
              </span>}
            </span>
            <span className="pc-row-chevron" aria-hidden="true"><ChevronRight className="shrink-0" size={18} strokeWidth={1.75} /></span>
          </Link>
        </li>;
      })}
    </ul>
    {sharedSection && <p className="pc-index-citation" lang={medium || locale}>{sharedSection}</p>}
  </>;
}

function ChapterIndex({ accountId, workspaceId, outline, bookId, locale, description, saved, refresh, position, filter, onNavigate }) {
  const t = personalCurriculumCopy(locale);
  const query = useCurriculumOutline(accountId, workspaceId, bookId);
  const book = query.data;
  const denied = [401, 403, 409].includes(query.error?.status);
  const selected = outline.node.kind === 'chapter' ? outline.node.id : null;
  const ready = query.isSuccess && !query.isPaused && matchingBook(outline, book, bookId);
  const list = useRef(null);
  const key = bookId + ':' + outline.release.manifestDigest;
  useEffect(() => {
    const pane = list.current?.querySelector('.pc-rows');
    const item = pane?.querySelector('[aria-current="page"]');
    if (!ready || !selected || !item) return;
    if (position.current?.key === key) pane.scrollTop = position.current.top;
    const row = item.getBoundingClientRect(), box = pane.getBoundingClientRect();
    if (row.top < box.top || row.bottom > box.bottom) {
      pane.scrollTop += row.top - box.top - Math.max(0, (box.height - row.height) / 2);
    }
  }, [key, position, ready, selected]);

  if (query.isPaused) return <p role="status" className="pc-status">{t('Reconnect to check your curriculum.')}</p>;
  if (query.isPending) return <WorkspaceSkeleton label={t('Checking chapters…')} />;
  if (!ready) return <div className="pc-place-recovery">
    <p role="alert">{t(denied ? 'Curriculum access unavailable' : query.isError ? 'Chapters could not be loaded.' : 'The outline changed. Refresh to see the current chapters.')}</p>
    <RequestReference id={query.error?.requestId} locale={locale} />
    {!denied &&
      <ProductAction busy={query.isFetching} onClick={() => { refresh(); query.refetch(); }}>{t('Try again')}</ProductAction>}
  </div>;
  if (!book.children.length) return <p className="pc-status" role="status">{t('No published {level} in this selection yet.', { level: t('Chapters').toLocaleLowerCase(locale) })}</p>;
  const index = selected ? book.children.findIndex(item => item.id === selected) : -1;
  return <div className="pc-index-list" ref={list} onScrollCapture={event => {
    if (event.target.classList.contains('pc-rows')) position.current = { key, top: event.target.scrollTop };
  }}>
    {selected && <div className="reader-turn">
      {[book.children[index - 1], book.children[index + 1]].map((item, i) => item && <Link key={item.id}
        to={address(item.id)} onClick={onNavigate} data-direction={i ? 'next' : 'previous'}>
        {!i && <ChevronLeft size={17} aria-hidden="true" />}
        <span>{t(i ? 'Next chapter' : 'Previous chapter')}</span>
        {i === 1 && <ChevronRight size={17} aria-hidden="true" />}
      </Link>)}
    </div>}
    <ChapterRows headingId={selected ? 'pc-adjacent-title' : 'pc-chapters-title'} subject={book.trail[0].id}
      rows={book.children} filter={filter} medium={book.source.medium} locale={locale} current={selected}
      saved={saved} onNavigate={onNavigate} description={selected ? undefined : description} />
  </div>;
}

// Use the actual space available after navigation, text resizing and zoom.
// The narrow detail has its own breadcrumb and never needs a sibling request.
function ChapterNavigation(props) {
  const nav = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setVisible(entry.contentRect.width > 0));
    observer.observe(nav.current);
    return () => observer.disconnect();
  }, []);
  return <nav ref={nav} className="pc-chapter-nav" aria-label={personalCurriculumCopy(props.locale)('Chapters')}>
    {visible && <ChapterIndex {...props} />}
  </nav>;
}

export default function PersonalCurriculum({ accountId, workspaceId, locale, lab, children: studyEntry }) {
  const t = personalCurriculumCopy(locale);
  const queryClient = useQueryClient();
  const client = useMemo(() => createPersonalCurriculum(() => firebaseAuth.currentProfile()?.id), []);
  const [params] = useSearchParams();
  const location = useLocation();
  const navigation = useNavigationType();
  const position = useRef(null);
  const returns = useRef(new Map());
  const nodeId = params.get('node');
  const viewKey = JSON.stringify([accountId, workspaceId, nodeId, params.get('explore') === '1']);
  const heading = useRef(null), focusedView = useRef(''), releaseBaseline = useRef(null);
  const preparationController = useRef(null), attempted = useRef(''), placeController = useRef(null);
  const pendingPlace = useRef(null);
  const query = useCurriculumOutline(accountId, workspaceId, nodeId);
  // The saved place is a separate read: a place that cannot be checked must never
  // block the outline, and an outline error must never hide a usable place.
  const shelf = !nodeId || query.data?.node?.kind === 'subject';
  const place = useCurriculumProgress(accountId, workspaceId, true, { includeRecent: shelf });
  const progress = useSubjectProgress(accountId, workspaceId,
    query.isSuccess && !query.isPaused && (shelf || query.data?.node?.kind === 'chapter')
      && query.data?.release?.manifestDigest,
    shelf && place.isSuccess && !place.isPaused && place.data,
    query.data?.node?.kind === 'chapter' ? query.data : null);
  const preparation = useMutation({
    mutationFn: ({ signal, account, workspace }) => client.prepare(account, workspace, signal),
    onSuccess: (_result, request) => {
      if (!request.signal.aborted && request.account === accountId && request.workspace === workspaceId && firebaseAuth.currentProfile()?.id === request.account) query.refetch();
    },
  });
  const start = useMutation({
    mutationFn: async ({ signal, account, workspace, node, command }) => {
      if (command.expectedRevision === undefined) {
        const latest = await client.progress(account, workspace, signal);
        command.expectedRevision = latest.revision ?? 0;
      }
      return client.start(account, workspace, node, signal, command);
    },
    onSettled: async (_result, _error, request) => {
      const stillCurrent = () => !request.signal.aborted && request.account === accountId &&
        request.workspace === workspaceId && firebaseAuth.currentProfile()?.id === request.account;
      if (!stillCurrent()) return;
      if ((!_error || _error.status === 409) && pendingPlace.current?.command === request.command) pendingPlace.current = null;
      const scope = { queryKey: ['account', accountId, 'personal-curriculum-place', workspaceId], exact: true };
      const recent = { queryKey: ['account', accountId, 'recent-curriculum-reading', workspaceId], exact: true };
      // Discard an in-flight read that may have begun before the write.
      await Promise.all([queryClient.cancelQueries(scope), queryClient.cancelQueries(recent)]);
      if (stillCurrent()) await Promise.all([queryClient.invalidateQueries(scope), queryClient.invalidateQueries(recent)]);
    },
  });
  function requestPreparation() {
    preparationController.current?.abort();
    const controller = new AbortController();
    preparationController.current = controller;
    preparation.mutate({ signal: controller.signal, account: accountId, workspace: workspaceId });
  }
  const starting = start.variables?.node === nodeId && start.variables.account === accountId &&
    start.variables.workspace === workspaceId && !start.variables.signal.aborted ? start : null;
  const failedSave = needsReadingSupport(starting?.error) ? starting.variables : null;
  const recovery = needsReadingSupport(place.error) ? place.error : failedSave ? starting.error : null;
  const historyCheck = useRef(null);
  const [checkingHistory, setCheckingHistory] = useState(false);
  useEffect(() => {
    setCheckingHistory(false);
    return () => {
      historyCheck.current?.abort();
      historyCheck.current = null;
    };
  }, [accountId, workspaceId, nodeId, query.data?.release?.manifestDigest]);

  async function refreshReading() {
    if (!failedSave || historyCheck.current || pendingPlace.current?.command !== failedSave.command) return;
    // A chapter refresh skips earlier places, which the save also validates.
    // Only a new full read may dismiss the warning. Keep the original command for an explicit retry.
    const keys = ['personal-curriculum-place', 'recent-curriculum-reading']
      .map(name => ['account', accountId, name, workspaceId]);
    const before = keys.map(key => queryClient.getQueryState(key));
    if (before.some(state => state && state.fetchStatus !== 'idle')) return;
    const check = new AbortController();
    historyCheck.current = check;
    setCheckingHistory(true);
    try {
      const latest = await client.progress(accountId, workspaceId, check.signal, { includeRecent: true });
      if (check.signal.aborted || failedSave.signal.aborted || pendingPlace.current?.command !== failedSave.command ||
          firebaseAuth.currentProfile()?.id !== accountId || latest.progress?.nodeId !== nodeId ||
          !latest.revision || latest.revision < (failedSave.command.expectedRevision ?? 0)) return;
      const { version, uid, revision, progress } = latest;
      const updated = Date.parse(progress.updatedAt);
      if (updated < Date.parse(progress.startedAt)) return;
      for (const [index, state] of before.entries()) {
        const prior = state?.data;
        if (state !== queryClient.getQueryState(keys[index]) || prior?.revision > revision ||
            (prior?.revision === revision && prior.progress?.nodeId !== nodeId) ||
            (prior?.progress?.nodeId === nodeId && Date.parse(prior.progress.updatedAt) > updated)) return;
      }
      queryClient.setQueryData(keys[0], { version, uid, workspaceId, revision, progress });
      if (before[1]) queryClient.setQueryData(keys[1], latest);
      start.reset();
    } catch {
      // Keep the original support reference when the history cannot be confirmed.
    } finally {
      if (historyCheck.current === check) {
        historyCheck.current = null;
        setCheckingHistory(false);
      }
    }
  }
  function recordPlace() {
    // The official document opens natively; saving the place is secondary and
    // reports its own outcome below the action.
    if (start.isPending || recovery) return;
    if (pendingPlace.current?.key !== viewKey) {
      pendingPlace.current = { key: viewKey, command: { commandId: crypto.randomUUID(),
        expectedRevision: place.data && !place.isError && !place.isPaused ? place.data.revision ?? 0 : undefined } };
    }
    placeController.current?.abort();
    const controller = new AbortController();
    placeController.current = controller;
    start.mutate({ signal: controller.signal, account: accountId, workspace: workspaceId, node: nodeId, command: pendingPlace.current.command });
  }
  const preparationKey = data => data ? `${accountId}:${workspaceId}:${data.selection?.kind}:${data.selection?.board || data.selection?.exam || ''}:${data.selection?.classLevel || ''}:${data.selection?.medium || ''}` : '';
  useEffect(() => {
    attempted.current = '';
    returns.current.clear();
    position.current = null;
    pendingPlace.current = null;
    preparationController.current?.abort();
    placeController.current?.abort();
    preparation.reset();
    start.reset();
  }, [accountId, workspaceId]);
  // The save status belongs only to the node whose official link was activated.
  useEffect(() => { start.reset(); }, [nodeId]);
  useEffect(() => () => { preparationController.current?.abort(); placeController.current?.abort(); }, []);
  useEffect(() => {
    const data = query.data;
    if (!data || nodeId || data.status !== 'preparing' || data.preparation?.status !== 'not_requested' || preparation.isPending) return;
    const key = preparationKey(data);
    if (attempted.current === key) return;
    attempted.current = key;
    requestPreparation();
  }, [query.data, nodeId]);
  useEffect(() => {
    if ((!query.data && !query.isError) || focusedView.current === viewKey) return;
    const initial = focusedView.current === '';
    focusedView.current = viewKey;
    if ((nodeId || !initial) && heading.current) {
      const savedRow = navigation === 'POP' && returns.current.get(location.key);
      const section = heading.current.closest('.personal-curriculum');
      if (savedRow && section && savedRow.edition === query.data?.release?.manifestDigest) {
        const restore = () => {
          // Continue, a breadcrumb and a row can all point at the same node.
          // Restore the actual list entry, including when its book is still loading.
          const target = [...section.querySelectorAll(savedRow.selector)]
            .find(link => link.getAttribute('href') === savedRow.href && link.getClientRects().length);
          if (!target) return false;
          target.focus({ preventScroll: true });
          const main = target.closest('main');
          if (main) main.scrollTop += target.getBoundingClientRect().top - savedRow.top;
          target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
          return true;
        };
        if (restore()) return;
        // A single book's chapters arrive after the subject itself.
        heading.current.focus();
        const waiting = () => section.querySelector('.pc-chapter-list .workspace-skeleton');
        if (!waiting()) return;
        const observer = new MutationObserver(() => {
          if (document.activeElement !== heading.current || restore() || !waiting()) observer.disconnect();
        });
        observer.observe(section, { childList: true, subtree: true });
        const stop = () => observer.disconnect();
        section.addEventListener('focusin', stop, { once: true });
        return () => { stop(); section.removeEventListener('focusin', stop); };
      }
      heading.current.focus();
    }
  }, [viewKey, nodeId, query.data, query.isError, location.key, navigation]);

  function rememberRow(event) {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const row = event.currentTarget;
    if (returns.current.size >= 16) returns.current.delete(returns.current.keys().next().value);
    const selector = row.closest('.pc-rows') ? '.pc-rows a' : row.closest('.reader-turn') ? '.reader-turn a'
      : row.matches('.course-book-link') ? '.course-book-link' : '.pc-subject-card';
    returns.current.set(location.key, { selector, href: row.getAttribute('href'), top: row.getBoundingClientRect().top,
      edition: query.data.release.manifestDigest });
  }
  const currentRelease = query.data?.release;
  // Remember a filter for browser Back in this mounted workspace only.
  const filterKey = JSON.stringify([viewKey, location.key, currentRelease?.manifestDigest]);
  const [filters, setFilters] = useState(new Map());
  const filter = {
    value: filters.get(filterKey) || '',
    onChange: value => setFilters(previous => {
      const next = new Map(previous);
      next.delete(filterKey);
      if (value) next.set(filterKey, value);
      if (next.size > 16) next.delete(next.keys().next().value);
      return next;
    }),
  };
  // The release notice is state, not a flag derived during one render: it stays
  // on screen for the rest of the visit to this view instead of flashing once.
  const [releaseNotice, setReleaseNotice] = useState('');
  useEffect(() => {
    const previous = releaseBaseline.current;
    const releaseChanged = Boolean(currentRelease && previous?.viewKey === viewKey && previous.id &&
      (previous.id !== currentRelease.id || previous.digest !== currentRelease.manifestDigest));
    if (releaseChanged) setReleaseNotice(`${currentRelease.academicYear} · ${t('Revision {revision}', { revision: currentRelease.revision })}`);
    releaseBaseline.current = currentRelease
      ? { viewKey, id: currentRelease.id, digest: currentRelease.manifestDigest }
      : { viewKey, id: null, digest: null };
  }, [viewKey, currentRelease]);
  useEffect(() => { setReleaseNotice(''); }, [viewKey]);
  // A new release may retire the saved node: re-check the place as soon as the
  // outline shows a different release instead of offering a node that is gone.
  const releaseKey = currentRelease ? `${currentRelease.id}:${currentRelease.manifestDigest}` : '';
  const seenRelease = useRef('');
  useEffect(() => {
    if (releaseKey && seenRelease.current && seenRelease.current !== releaseKey) place.refetch();
    if (releaseKey) seenRelease.current = releaseKey;
  }, [releaseKey]);

  const Heading = nodeId ? 'h1' : 'h2';
  if (query.isPaused || query.isPending) return <>
    {nodeId && <h1 className="v-title">{t('Personal curriculum')}</h1>}
    {query.isPaused ? <p className="pc-status" role="status">{t('Reconnect to check your curriculum.')}</p>
      : <WorkspaceSkeleton label={t('Checking your curriculum…')} variant={nodeId ? 'list' : 'covers'} />}
  </>;
  if (query.isError) {
    const missing = query.error?.status === 404;
    const denied = [401, 403, 409].includes(query.error?.status);
    const title = denied ? t('Curriculum access unavailable') : missing ? t('Curriculum selection unavailable') : t('Curriculum temporarily unavailable');
    const message = denied ? t('This account cannot open this curriculum selection.')
      : missing ? t('This curriculum selection is not available.')
        : t('Your curriculum could not be checked. Your saved work is unaffected.');
    return <ProductPanel className="pc-state" role="alert" aria-labelledby="pc-error-title">
      <LibraryBig size={30} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <Heading id="pc-error-title" ref={heading} tabIndex={-1}>{title}</Heading>
      <p>{message}</p>
      <RequestReference id={query.error?.requestId} locale={locale} />
      <div className="pc-actions">{nodeId && <ProductAction to={address()}>{t('Back to subjects')}</ProductAction>}
        {!denied && <ProductAction onClick={() => query.refetch()}>{t('Try again')}</ProductAction>}</div>
    </ProductPanel>;
  }
  const data = query.data;
  if (!data) return null;

  if (data.status === 'preparing') {
    const selection = [data.selection?.board || data.selection?.exam, data.selection?.classLevel, languageName(locale, data.selection?.medium)].filter(Boolean).join(' · ');
    const saved = ['open', 'ready'].includes(data.preparation?.status);
    return <ProductPanel className="pc-state pc-preparing" lang={locale} aria-labelledby="pc-preparing-title" aria-busy={preparation.isPending}>
      <LibraryBig size={34} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <Heading id="pc-preparing-title" ref={heading} tabIndex={-1}>{t('Curriculum not yet available')}</Heading>
      {selection && <p className="pc-context">{selection}</p>}
      <p>{t('This selection has no verified published curriculum yet. Your learning preferences and saved work remain available.')}</p>
      {saved ? <p role="status" className="pc-saved">{t('Preparation request saved. The verified curriculum will appear here when it is published.')}</p>
        : <ProductAction variant="primary" busy={preparation.isPending} onClick={requestPreparation}>{t(preparation.isPending ? 'Saving request…' : 'Save preparation request')}</ProductAction>}
      {preparation.isError && !preparationController.current?.signal.aborted && <p role="alert" className="v-notice v-error">{t('The preparation request could not be saved. Try again when connected.')}</p>}
    </ProductPanel>;
  }
  if (data.status === 'not_applicable') return <ProductPanel className="pc-state" role="status">
    <Heading ref={heading} tabIndex={-1}>{t('This curriculum selection is not available.')}</Heading>
    {nodeId && <ProductAction to={address()}>{t('Back to subjects')}</ProductAction>}
  </ProductPanel>;

  const isRoot = !nodeId;
  const trail = data.trail || [];
  const selected = isRoot ? null : data.node;
  const source = isRoot ? null : data.source;
  const title = isRoot ? t('Subjects') : selected.title;
  const children = isRoot ? data.subjects : data.children;
  const level = isRoot ? 'Subjects' : levelTitles[selected?.kind] || 'Concepts';
  const leaf = selected?.kind === 'concept';
  const emptyTopic = selected?.kind === 'topic' && !children.length;
  const count = (kind, value) => t(`{count} ${value === 1 ? singular[kind] : plural[kind]}`, { count: value });
  // Children are counted by the parent's kind: a subject holds books, a book
  // chapters. Outline references stay out of prose and appear as row markers.
  const totalChildren = rows => rows.reduce((sum, item) => sum + (Number.isInteger(item.childCount) ? item.childCount : 0), 0);
  const outlineDetails = (item, sharedSection = false) => item.kind === 'topic'
    ? (item.childCount ? count('topic', item.childCount) : '')
    : [sharedSection ? null : item.sourceSection, item.childCount ? count(item.kind, item.childCount) : null].filter(Boolean).join(' · ');
  const providerNames = isRoot ? [...new Set(children.map(item => item.source?.provider).filter(Boolean))] : [];
  // Only repeat a publisher when it disambiguates two subjects with the same title.
  const repeatedTitles = new Set();
  if (isRoot && providerNames.length > 1) {
    const seen = new Set();
    for (const item of children) {
      if (seen.has(item.title)) repeatedTitles.add(item.title);
      seen.add(item.title);
    }
  }
  const selection = data.selection;
  const grade = selection?.classLevel ? t('Class {number}', { number: selection.classLevel.slice(6) }) : selection?.exam;
  const singleBook = selected?.kind === 'subject' && children.length === 1 ? children[0] : null;
  const subjects = isRoot && children.length > 5 ? matchingRows(children, filter.value) : children;
  const rootContext = isRoot ? [
    grade,
    selection?.board || (providerNames.length === 1 ? providerNames[0] : null),
    data.release?.academicYear,
    data.release ? languageName(locale, data.release.medium) : null,
  ].filter(Boolean).join(' · ') : '';
  const nodeFacts = !isRoot && selected ? [
    ['subject','book'].includes(selected.kind) ? grade : null,
    selected.kind === 'chapter' && source ? grade : selection?.board || source?.provider,
    selected.kind === 'subject' && totalChildren(children) ? count('book', totalChildren(children)) : null,
    selected.kind === 'book' ? count('book', children.length) : null,
    selected.kind === 'book' && totalChildren(children) ? count('chapter', totalChildren(children)) : null,
    (selected.kind !== 'chapter' || !source) && learnable.includes(selected.kind) ? selected.sourceSection : null,
    selected.kind === 'chapter' && children.length ? count('chapter', children.length) : null,
    selected.kind === 'topic' && children.length ? count('topic', children.length) : null,
  ].filter(Boolean) : [];
  const placeUnavailable = place.isError || place.isPaused;
  const saved = placeUnavailable ? null : place.data?.progress || null;
  const savedHere = Boolean(selected && saved?.nodeId === selected.id);
  const sourceNoun = source ? t(sourceNouns[source.kind] || 'source') : '';
  const official = source ? t('official {source}', { source: sourceNoun }) : '';
  let placeStatus = null;
  if (recovery) placeStatus = { text: t('Help with your saved place'), help: <>
    <ReadingPlaceHelp error={recovery} locale={locale} />
    {failedSave && <ProductAction variant="quiet" onClick={refreshReading} busy={checkingHistory}
      disabled={place.isFetching || place.isPaused}>{connectedSurfaceCopy(locale)('Refresh reading')}</ProductAction>}
  </> };
  else if (starting?.isPending) placeStatus = { role: 'status', text: t('Saving your place…') };
  else if (starting?.isError && starting.error?.status === 409) placeStatus = { role: 'alert',
    text: saved ? t('Another device saved {title} as your reading place.', { title: saved.title }) : t('Your reading place changed on another device.') };
  else if (savedHere && !starting?.isError) placeStatus = { role: 'status', text: t('Saved on {date}', {date: openedDate(locale, saved.updatedAt)}) };
  else if (starting && !starting.variables.signal.aborted && (starting.isError || starting.isSuccess)) {
    placeStatus = { role: 'alert', text: t('Your saved place could not be confirmed.') };
  }

  const indexProps = {
    accountId, workspaceId, outline: data, filter, locale, description: outlineDetails, saved, refresh: query.refetch, position,
  };
  const showSubject = selected?.kind === 'subject';
  const featured = showSubject && subjectExample(data,nodeId,lab);
  const canExplore = featured || learnable.includes(selected?.kind);
  const model = canExplore && (featured?.model || exampleFor(title, studyArt({ subject: trail[0].title })));
  if (canExplore && params.get('explore') === '1') {
    return <StudyExample key={viewKey + ':' + releaseKey} heading={heading} model={model || 'reading'} locale={locale}
      accountId={accountId} workspaceId={workspaceId} outline={data} savePlace={featured || recovery ? undefined : recordPlace} placeStatus={placeStatus} />;
  }
  const guide = !model && canExplore && notesFor(studyArt({ subject: trail[0].title }), locale);
  const resumeBook = savedInBook(saved, trail[0]?.id, singleBook?.id || (selected?.kind === 'book' ? selected.id : null));
  return <section className="personal-curriculum" lang={locale} aria-labelledby="pc-title" aria-busy={query.isFetching} data-view={isRoot ? 'root' : 'node'}>
    {!isRoot && <nav className="pc-trail" aria-label={t('Curriculum navigation')}>
      <Link to={address()} className="pc-trail-root"><ChevronLeft size={16} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />{t('Subjects')}</Link>
      {trail.map((item, index) => <span className="pc-crumb" key={item.id}>
        <ChevronRight size={14} className="shrink-0" strokeWidth={1.75} aria-hidden="true" />
        {index === trail.length - 1
          ? <span aria-current="page" lang={source?.medium || locale}>{item.title}</span>
          : <Link to={address(item.id)} lang={source?.medium || locale}>{item.title}</Link>}
      </span>)}
    </nav>}
    {isRoot && releaseNotice && <p className="pc-release-note" role="status">{t('Curriculum updated to release {release}. This page now shows the latest published version.', { release: releaseNotice })}</p>}
    {isRoot && place.isPending && !place.isPaused && <WorkspaceSkeleton label={t('Checking where you left off…')} rows={1} />}
    {placeStatus?.help || ((isRoot || learnable.includes(selected?.kind)) && (place.isError || place.isPaused) && <div className="pc-place-recovery" role={place.isError ? 'alert' : 'status'}>
      <p>{place.isPaused ? t('Reconnect to check your saved place.') : t('Your saved place could not be checked. The curriculum is still available. Try again without losing any saved work.')}</p>
      <RequestReference id={place.error?.requestId} locale={locale} />
      <ProductAction busy={place.isFetching} onClick={() => place.refetch()}>{t('Try again')}</ProductAction>
    </div>)}
    {isRoot && saved && <ProductPanel variant="soft" className="pc-continue" aria-labelledby="pc-continue-title">
      <CourseArtwork title={saved.title} subject={saved.trail?.[0]?.title} />
      <div className="pc-continue-copy">
        <p className="pc-eyebrow">{t('Continue where you left off')}</p>
        <p className="pc-continue-title" id="pc-continue-title" lang={data.release?.medium || locale} role="heading" aria-level="2">{saved.title}</p>
        <p className="pc-context">{saved.trail.length > 1 ? saved.trail[0].title + ' · ' : ''}{t('Opened on {date}', { date: openedDate(locale, saved.updatedAt) })}</p>
      </div>
      <ProductAction variant="primary" to={address(saved.nodeId)}>{t('Continue')}</ProductAction>
    </ProductPanel>}
    {!isRoot && releaseNotice && <p className="pc-release-note" role="status">{t('Curriculum updated to release {release}. This page now shows the latest published version.', { release: releaseNotice })}</p>}
    <div className="pc-layout" data-kind={singleBook ? 'outline' : selected?.kind || 'root'}>
      <div className="pc-pane">
        {isRoot
          ? <header className="pc-header pc-header-root">
            <div>
              <h2 id="pc-title" ref={heading} tabIndex={-1}>{t('Your subjects')}</h2>
              {rootContext && <p className="pc-context">{rootContext}</p>}
            </div>
            {children.length > 5 && <OutlineFilter {...filter} subjects locale={locale} count={subjects.length} />}
          </header>
          : <header className="pc-header">
            <CourseArtwork subject={showSubject ? selected.id : trail[0]?.id} title={selected.title} />
            <div>
              {!showSubject && selected.kind !== 'chapter' && <p className="pc-eyebrow">{t(kindTitles[selected.kind] || 'Concept')}</p>}
              <h1 id="pc-title" ref={heading} tabIndex={-1} lang={source?.medium || locale}>{title}</h1>
              {nodeFacts.length > 0 && <p className="pc-context">{nodeFacts.join(' · ')}</p>}
              {showSubject && <SubjectProgress subject={selected} progress={progress} locale={locale} />}
              {selected.kind === 'chapter' && progress.positions.get(trail[0].id) &&
                <SubjectProgress subject={trail[0]} progress={progress} locale={locale} current />}
              {resumeBook && <div className="pc-resume-book">
                <ProductAction variant="primary" to={address(saved.nodeId)} aria-describedby="pc-resume-place">
                  {t('Continue')}
                </ProductAction>
                <span id="pc-resume-place" lang={source?.medium || locale}>{saved.title}</span>
              </div>}
            </div>
          </header>}
        {selected?.kind === 'topic' && studyEntry}
        {featured && <Link className="pc-featured-visual" to={examplePath('learn',selected.id)}>
          <ExamplePrint model={model}/>
          <span>
            <small>{exampleCopy(locale)('Visionary example')}</small>
            <strong>{exampleContent(model,locale).name}</strong>
            <span><Play size={14} aria-hidden="true" fill="currentColor"/>{lessonCopy(locale)('Explore in 3D')}</span>
          </span>
        </Link>}
        {learnable.includes(selected?.kind) && <div className="pc-study-tools">
          <Link to={examplePath('learn', selected.id)} className="pc-example"
            aria-label={model ? exampleCopy(locale)('Explore an example') : lessonCopy(locale)('3D topic map')} aria-describedby="pc-example-title">
            <ExamplePrint model={model || 'reading'}/>
            <span className="pc-example-label">
              <strong id="pc-example-title">{model ? exampleContent(model, locale).name : lessonCopy(locale)('3D topic map')}</strong>
              <span className="pc-play"><Play size={14} fill="currentColor" aria-hidden="true"/>{exampleCopy(locale)('Explore')}</span>
            </span>
          </Link>
          {guide && <Link className="pc-example pc-notes" to={'/dashboard/build?' +
            new URLSearchParams({ curriculum: selected.id, notes: '1' })}>
            <span className="pc-note-page">
              <BookOpen size={22} aria-hidden="true"/>
              <strong>{guide.name}</strong>
              <span>{guide.prompts[0]}</span>
            </span>
            <span className="pc-play">{exampleCopy(locale)('Start notes')}</span>
          </Link>}
          <ProductAction variant="quiet" to={curriculumAskLink(selected.id)}>
            <MessageCircle size={19} aria-hidden="true"/>{t(selected.kind === 'chapter' ? 'Ask about this chapter' : 'Ask about this topic')}
          </ProductAction>
          {placeStatus?.role === 'status' && <span className="pc-in-place" id="pc-place-status" role="status"><Bookmark size={18} fill="currentColor" aria-hidden="true"/>{placeStatus.text}</span>}
          {source && !savedHere && !placeStatus && <ProductAction variant="quiet" onClick={recordPlace} busy={start.isPending}>
            <Bookmark size={18} aria-hidden="true"/>{t('Save my place')}
          </ProductAction>}
        </div>}
        {!leaf && !singleBook && !(selected?.kind === 'chapter' && !children.length && source) && <section className="pc-level" aria-labelledby={isRoot ? undefined : 'pc-level-title'}>
          {!isRoot && selected.kind !== 'book' && <h2 id="pc-level-title" className={emptyTopic ? 'pc-empty-concepts' : undefined}>
            {t(emptyTopic ? 'Concepts are being curated' : level)}
          </h2>}
          {isRoot && !subjects.length && children.length > 0 && <p className="outline-empty">{t('No matching subjects')}</p>}
          {isRoot && subjects.length > 0 && <ul className="pc-subject-grid">
            {subjects.map(item => <li key={item.id}>
              <Link to={address(item.id)} onClick={rememberRow} className="pc-subject-card">
                <CourseArtwork subject={item.id} title={item.title} />
                <span className="pc-subject-copy">
                  <strong lang={item.source.medium}>{item.title}</strong>
                  <SubjectProgress subject={item} progress={progress} locale={locale}
                    provider={repeatedTitles.has(item.title) ? item.source.provider : null}
                    fallback={[item.bookCount > 1 ? count('subject', item.bookCount) : null,
                      count('book', item.chapterCount)].filter(Boolean).join(' · ')} />
                </span>
                <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </li>)}
          </ul>}
          {!isRoot && selected.kind === 'book' && <ChapterRows headingId="pc-level-title" rows={children}
            subject={trail[0].id} filter={filter} medium={source?.medium} locale={locale}
            description={outlineDetails} saved={saved} onNavigate={rememberRow} />}
          {!isRoot && selected.kind !== 'book' && children.length > 0 && (selected.kind === 'chapter'
            ? <PublishedChapterTopics practice={progress.index} accountId={accountId} workspaceId={workspaceId} outline={data} locale={locale} onNavigate={rememberRow}
              after={params.get('afterTopic')} description={outlineDetails} refreshOutline={query.refetch} />
            : <OutlineRows rows={children} medium={source?.medium} locale={locale} description={outlineDetails} saved={saved} onNavigate={rememberRow} />)}
          {!children.length && selected?.kind !== 'topic' && <p className="pc-status" role="status">{t('No published {level} in this selection yet.', { level: t(level).toLocaleLowerCase(locale) })}</p>}
        </section>}
        {!isRoot && learnable.includes(selected?.kind) && source && <ProductPanel variant="soft" className="pc-start" aria-labelledby="pc-start-title">
          <div className="pc-start-copy">
            <span className="pc-source-symbol" aria-hidden="true"><BookOpen size={26} strokeWidth={1.75} /></span>
            <h3 id="pc-start-title">{t('Official {source}', { source: sourceNoun })}</h3>
            {source.provider && <p>{source.provider}</p>}
            {selected.kind === 'chapter' && ((selection?.board && selection.board !== source.provider) || selected.sourceSection) &&
              <p>{[selection?.board !== source.provider && selection?.board, selected.sourceSection].filter(Boolean).join(' · ')}</p>}
          </div>
          <div className="pc-start-action">
            <ProductAction variant={model ? 'quiet' : !children.length && selected.kind === 'chapter' ? 'primary' : 'secondary'} href={source.officialUrl} target="_blank" rel="noopener noreferrer" onClick={recordPlace}
              aria-describedby={placeStatus?.role ? 'pc-place-status' : undefined}>{t('Read in the {source}', { source: official })}<ArrowUpRight size={18} className="shrink-0" strokeWidth={1.75} aria-hidden="true" /><span className="sr-only"> {t('Opens in a new tab')}</span></ProductAction>
            {!placeStatus && <p className="pc-place-status">{t('Opening this document saves your place.')}</p>}
            {placeStatus?.role === 'alert' && <p id="pc-place-status" className="pc-place-status v-error" role="alert">{placeStatus.text}</p>}
            {!recovery && <RequestReference id={starting?.error?.requestId} locale={locale} />}
            {placeStatus?.role === 'alert' && <div className="pc-actions">
              {saved && !savedHere && <ProductAction to={address(saved.nodeId)}>{t('Open saved place')}</ProductAction>}
              <ProductAction onClick={recordPlace} busy={place.isFetching}>{t('Save this reading place')}</ProductAction>
            </div>}
          </div>
        </ProductPanel>}
        {singleBook && source && <a className="course-document" href={source.officialUrl} target="_blank" rel="noopener noreferrer">
          <BookOpen size={18} aria-hidden="true" />{t('Official {source}', { source: sourceNoun })}<ArrowUpRight size={16} aria-hidden="true" />
          <span className="sr-only">{t('Opens in a new tab')}</span>
        </a>}
        {!isRoot && <SourceFacts source={source} release={data.release} locale={locale} t={t} book={singleBook} onNavigate={rememberRow} />}
        {!!data.prerequisites?.length && <section className="pc-prerequisites" aria-labelledby="pc-prerequisites-title"><h2 id="pc-prerequisites-title">{t('Prerequisites')}</h2><ul className="pc-rows">{data.prerequisites.map(item => <li key={item.id}><Link to={address(item.id)}><span className="pc-item-copy"><strong>{item.title}</strong>{item.pointNumber && <span className="pc-meta">{t('Derived outline reference: {number}', { number: item.pointNumber })}</span>}</span><span className="pc-row-chevron" aria-hidden="true"><ChevronRight className="shrink-0" size={18} strokeWidth={1.75} /></span></Link></li>)}</ul></section>}
      </div>
      {singleBook && <section className="pc-chapter-list" aria-label={t('Chapters')}>
        <ChapterIndex {...indexProps} bookId={singleBook.id} onNavigate={rememberRow} />
      </section>}
      {selected?.kind === 'chapter' && <ChapterNavigation {...indexProps} bookId={trail[1].id} />}
    </div>
  </section>;
}

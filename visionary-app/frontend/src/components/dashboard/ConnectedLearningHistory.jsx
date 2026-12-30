import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadingPlaceHelp from './ReadingPlaceHelp';
import SessionEvidence from './SessionEvidence';
import { needsReadingSupport } from '@/services/personalCurriculum';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { BookOpen, ChevronRight, RefreshCw } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createLearningClosure, listRecentLearning } from '@/services/connectedLearning';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { dateLocale } from '@/lib/datetime';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { conceptLabel } from '@/lib/learningSessionPresentation';
import { connectedReadState } from '@/lib/connectedReadState';
import WorkspaceDetails from './WorkspaceDetails';
import ProductState from '@/components/ui/ProductState';
import RequestReference from '@/components/ui/RequestReference';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductAction from '@/components/ui/ProductAction';
import CourseArtwork from '@/components/ui/CourseArtwork';
import EmptyArtwork from '@/components/ui/EmptyArtwork';

const sessions = createLearningClosure(() => firebaseAuth.currentProfile()?.id);

const subscribe = listener => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();
const serverOnline = () => true;

function ReadingRow({ place, current, t, formatter }) {
  const subject = place.trail?.[0]?.title;
  return <li className="v-saved-learning-row v-progress-reading" data-current={current || undefined}>
    <Link to={'/dashboard/learn?' + new URLSearchParams({ node: place.nodeId })}>
      <CourseArtwork title={place.title} subject={subject} />
      <span className="v-progress-item">
        <span className="v-muted" dir="auto">{subject || t(current ? 'Saved place' : 'Curriculum reading')}</span>
        <span data-type="item" dir="auto">{place.title}</span>
        <time className="v-muted" dateTime={place.updatedAt}>{formatter.format(new Date(place.updatedAt))}</time>
      </span>
      <span className={current ? 'progress-continue' : undefined}>
        {current && <span>{t('Continue learning')}</span>}
        <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
      </span>
    </Link>
  </li>;
}

export default function ConnectedLearningHistory({ accountId, embedded = false, disclosureTitle, reading, practice }) {
  const online = useSyncExternalStore(subscribe, isOnline, serverOnline);
  const { data, active, status } = useConnectedWorkspace();
  const workspaceId = active?.id || null;
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const [confirmation, setConfirmation] = useState(null);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState(null);
  const lock = useRef(false);
  const confirmFocus = useRef(null), headingFocus = useRef(null), returnFocus = useRef(null);
  const closeTriggers = useRef(new Map());
  const [after, setAfter] = useState(null);
  function openPage(cursor) {
    setNotice(null);
    setConfirmation(null);
    returnFocus.current = 'history';
    setAfter(cursor);
  }
  const query = useQuery({
    queryKey: ['account', accountId, 'saved-learning', workspaceId, after],
    queryFn: ({ signal }) => listRecentLearning(accountId, { after, workspaceId, signal,
      currentAccount: () => firebaseAuth.currentProfile()?.id }),
    enabled: Boolean(accountId && workspaceId && status === 'ready'),
    refetchInterval: 30000,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchOnMount: 'always',
    retry: false,
    gcTime: 0,
  });
  // Authentication, workspace denial and a stale conflict need different recovery.
  const readState = connectedReadState(query);
  const errorStatus = query.error?.status;
  const denied = [401, 403, 404].includes(errorStatus), conflict = errorStatus === 409;
  const unavailable = denied || conflict;
  useEffect(() => {
    setAfter(null); setConfirmation(null); setNotice(null); returnFocus.current = null;
  }, [accountId, workspaceId]);
  useEffect(() => {
    if (confirmation && !working) confirmFocus.current?.focus();
  }, [confirmation, working]);
  useEffect(() => {
    if (confirmation || query.isFetching || !returnFocus.current) return;
    const target = closeTriggers.current.get(returnFocus.current) || headingFocus.current;
    if (returnFocus.current === 'history') target?.scrollIntoView({ block: 'nearest' });
    target?.focus({ preventScroll: true });
    returnFocus.current = null;
  }, [confirmation, query.isFetching]);
  useEffect(() => {
    if (after && query.data?.items.length === 0) setAfter(null);
  }, [after, query.data]);
  const items = unavailable ? [] : query.data?.items || [];
  // The first page combines two distinct sets of server records. The cursor
  // only addresses lesson history, so older pages must not repeat positions.
  const showReading = reading && !after;
  const readingLost = [401, 403, 404, 409].includes(reading?.error?.status);
  const readingHelp = needsReadingSupport(reading?.error);
  const places = showReading && !readingLost && !readingHelp && reading.data
    ? [reading.data.progress, ...reading.data.previous].filter(Boolean) : [];
  const rows = [...places, ...items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const offline = Boolean(reading) && (!online || query.isPaused || reading.isPaused);
  const waitingForReading = showReading && reading.isPending && !offline;
  const hasPractice = !offline && practice && !practice.isError && !practice.isPaused;
  const continuing = hasPractice ? practice.currentPractice?.id : null;
  const practiceDue = new Map(hasPractice ? practice.due.map(item => [item.id, item]) : []);
  const empty = !after && !rows.length && readState === 'ready' && !offline &&
    (!reading || (reading.isSuccess && !reading.isPaused));
  const busy = working || (query.isFetching && !query.isPaused) || waitingForReading;
  const closeBlocked = offline || Boolean(reading && query.isError);
  const refresh = () => {
    void query.refetch();
    if (showReading && !readingHelp) void reading.refetch();
    if (practice) void practice.refetch();
  };
  const toSession = item => {
    const params = new URLSearchParams({ session: item.id });
    const due = practiceDue.get(item.id);
    if (item.status === 'active' && item.id === continuing) params.set('step', 'practice');
    else if (due && !item.title && item.status === 'active') params.set('step', due.practice || due.phase === 'check_passed' ? 'practice' : 'review');
    return '/dashboard/learn?' + params;
  };
  const loadError = errorStatus === 401
    ? t('Your session has ended. Sign in and try again.')
    : denied
      ? t(errorStatus === 404 ? 'This history is unavailable.' : 'This learning history is not available in the current workspace.')
      : conflict
        ? t('This learning history changed. Refresh to review the latest sessions.')
        : items.length
          ? t('Could not refresh. The sessions below are from the last successful check.')
          : t('Saved learning could not be loaded. Check your connection and retry.');
  async function closeSession() {
    if (!confirmation || lock.current || unavailable || closeBlocked) return;
    lock.current = true;
    setWorking(true);
    setNotice(null);
    try {
      const { id, commandId } = confirmation;
      const revision = confirmation.revision ?? await sessions.read(accountId, id);
      if (revision.workspaceId !== workspaceId) throw Object.assign(new Error('This session is unavailable in this workspace.'), { status: 403 });
      if (revision.status === 'active') {
        setConfirmation({ id, commandId, revision });
        await sessions.close(accountId, id, revision, commandId);
      }
      const latest = await query.refetch({ throwOnError: true });
      if (practice) void practice.refetch();
      const row = latest.data?.items.find(item => item.id === id);
      setConfirmation(null);
      setNotice({ text: row?.status === 'cancelled' ? t('Learning session closed.') : t('Refresh your sessions to see the latest status.') });
    } catch (error) {
      if ([401, 403, 404, 409].includes(error.status)) {
        await query.refetch();
        setConfirmation(null);
      }
      setNotice({ error: true, requestId: error.requestId, text: error.status === 409
        ? t('This session changed on another device. Review it before closing it.')
        : t('Could not confirm the session was closed. Refresh or try again.') });
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }

  const formatter = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' });
  const archiveDate = new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeZone: 'UTC' });
  const Heading = embedded ? 'h2' : 'h1';
  const sessionState = item => item.status === 'completed' ? deviceTransferCopy(locale, 'Earlier completed lesson')
    : item.archivedExample ? t('Earlier example') : item.status === 'cancelled' ? t('Closed')
      : item.phase === 'check_passed' ? t('Check passed')
        : item.phase === 'review_suggested' ? t('Review suggested') : t('In progress');
  // A saved chapter and a practice session are different records. Offer the
  // optional disclosure only when there is a session or a read to recover.
  if (disclosureTitle && (readState === 'pending' || (readState === 'ready' && !items.length && !after && !query.data?.nextCursor))) return null;
  const history = <ProductPanel aria-labelledby="saved-learning-heading" variant={reading ? 'plain' : 'panel'}
    className={reading ? 'v-saved-learning v-progress-history' : 'v-saved-learning'} lang={locale}>
    <header className="v-saved-learning-header">
      <div className={reading && empty ? 'sr-only' : 'v-saved-learning-heading'}>
        <Heading id="saved-learning-heading" ref={headingFocus} tabIndex={-1}>
          {t(reading ? (after ? 'Earlier sessions' : 'Saved learning') : 'Lesson sessions')}
        </Heading>
      </div>
      <div className="v-saved-learning-tools">
        {!reading && <Link className="v-action-link" to="/dashboard/learn/sources">{t('Learning library')}</Link>}
        {!denied && <ProductAction variant="quiet" disabled={offline}
          busy={busy}
          title={reading ? t('Refresh sessions') : undefined} onClick={refresh}>
          {reading && <RefreshCw size={18} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
          <span className={reading && !query.isError ? 'sr-only' : undefined}>
            {query.isFetching && !query.isPaused ? t('Checking…') : t('Refresh sessions')}
          </span>
        </ProductAction>}
        {errorStatus === 401 && <ProductAction to="/login">{t('Sign in')}</ProductAction>}
        {(errorStatus === 403 || errorStatus === 404) && <ProductAction to="/dashboard/workspaces">{t('Workspaces')}</ProductAction>}
      </div>
    </header>
    {offline && <p className="v-muted" role="status">{t('Reconnect to update your learning history.')}</p>}
    {!offline && readState === 'pending' && <WorkspaceSkeleton label={t('Checking your saved sessions…')} variant="compact" rows={3} />}
    {!reading && query.isPaused && <p role="status" className="mt-4">{t(items.length ? 'Could not refresh. The sessions below are from the last successful check.' : 'Reconnect to check your saved learning.')}</p>}
    {query.isError && !offline && !query.isPaused && <div role="alert" className="v-error">
      <p>{loadError}</p><RequestReference id={query.error?.requestId} locale={locale} />
    </div>}
    {waitingForReading && readState !== 'pending' && <WorkspaceSkeleton label={t('Checking your recent reading…')} variant="compact" rows={3} />}
    {showReading && readingHelp && <ReadingPlaceHelp error={reading.error} locale={locale} />}
    {showReading && reading.isError && !readingHelp && !offline && <div className="v-progress-retry" role="status">
      <p>{t(readingLost ? 'Check your personal workspace to find this reading history.' : 'Recent reading could not be checked.')}</p>
      {places.length > 0 && <p className="v-muted">{t('Showing the last saved reading places.')}</p>}
      <RequestReference id={reading.error?.requestId} locale={locale} />
      {readingLost ? <ProductAction to="/dashboard/workspaces">{t('Workspaces')}</ProductAction>
        : <ProductAction busy={reading.isFetching} onClick={() => reading.refetch()}>{t('Refresh reading')}</ProductAction>}
    </div>}
    {(practice?.isError || practice?.currentPracticeUnavailable) && !offline && <div className="v-progress-retry" role="status">
      <p>{t(practice.currentPracticeUnavailable ? 'Your unfinished practice could not be checked.' : 'Practice availability could not be checked.')}</p>
      <RequestReference id={practice.error?.requestId} locale={locale} />
      <ProductAction busy={practice.isFetching} onClick={() => practice.refetch()}>{t('Refresh practice')}</ProductAction>
    </div>}
    {empty && (reading ? <ProductState className="v-progress-first" headingLevel={3}
      artwork={<EmptyArtwork kind="reading" />} title={t('No saved chapters or lesson sessions yet')}
      description={t('Open a chapter or start a lesson. You’ll find it here when you come back.')}
      actions={<ProductAction variant="primary" to="/dashboard/learn">{t('Start learning')}</ProductAction>} />
      : <div className="v-saved-learning-empty">
        <span className="v-saved-learning-empty-mark" aria-hidden="true"><BookOpen size={20} className="shrink-0" strokeWidth={1.75} /></span>
        <div>
          <h3>{t('No lesson sessions yet')}</h3>
          <p className="v-muted">{t('Start a lesson to see your progress here.')}</p>
        </div>
      </div>)}
    {rows.length > 0 && <ol className="v-saved-learning-list">
      {rows.map(item => item.nodeId
        ? <ReadingRow key={'reading:' + item.nodeId} place={item} current={item === reading.data.progress} {...{ t, formatter }} />
        : <li className="v-saved-learning-row" key={item.id}>
        <div className="v-saved-learning-body">
          <div className="v-saved-learning-title">
            {reading && (item.title || item.status === 'active' && !item.archivedExample)
              ? <Link className="v-action-link" data-type="item" to={toSession(item)}>
                <span>{item.title ?? t(conceptLabel(item.concept))}</span>
                <ChevronRight size={20} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
              </Link>
              : item.title
                ? <Link className="v-action-link" data-type="item" to={toSession(item)}>{item.title}</Link>
                : <p data-type="item">{t(conceptLabel(item.concept))}</p>}
          </div>
          <p className="v-saved-learning-statusline">
            {!reading && <span className="v-saved-learning-dot" data-status={item.status} aria-hidden="true" />}
            <span className="v-saved-learning-state" data-status={item.status}>
              {item.status === 'active' && item.id === continuing ? t('Practice in progress') : sessionState(item)}
            </span>
            {item.status === 'active' && item.id !== continuing && practiceDue.has(item.id) && <span>{t('Practice due')}</span>}
            {!reading && <span aria-hidden="true">·</span>}
            <time dateTime={item.updatedAt}>{(item.status === 'completed' ? archiveDate : formatter).format(new Date(item.updatedAt))}</time>
          </p>
          {reading && !offline && status === 'ready' && readState === 'ready' && !query.isError &&
            item.status === 'active' && !item.archivedExample && confirmation?.id !== item.id &&
            <SessionEvidence key={JSON.stringify([accountId, workspaceId, item.id, item.updatedAt])}
              accountId={accountId} workspaceId={workspaceId} sessionId={item.id} t={t} />}
          {item.status === 'active' && confirmation?.id !== item.id &&
            <ProductAction variant="quiet" busy={working} disabled={closeBlocked}
              ref={node => { if (node) closeTriggers.current.set(item.id, node); else closeTriggers.current.delete(item.id); }}
              onClick={() => { returnFocus.current = item.id; setConfirmation({ id: item.id, commandId: crypto.randomUUID() }); setNotice(null); }}>{t('Close session')}</ProductAction>}
          {item.status === 'active' && confirmation?.id === item.id && <div className="v-saved-learning-confirm"
            role="group" aria-label={item.title ?? t(conceptLabel(item.concept))}
            onKeyDown={event => { if (event.key === 'Escape' && !working) setConfirmation(null); }}>
            <p>{t('Close this session? Its past learning history will stay in your account.')}</p>
            <div>
              <ProductAction ref={reading ? undefined : confirmFocus} variant="danger" busy={working} disabled={closeBlocked} onClick={closeSession}>{working ? t('Closing…') : t('Confirm close')}</ProductAction>
              <ProductAction ref={reading ? confirmFocus : undefined} disabled={working} onClick={() => setConfirmation(null)}>{t('Keep open')}</ProductAction>
            </div>
          </div>}
        </div>
      </li>)}
    </ol>}
    {(after || query.data?.nextCursor) && <footer className="v-saved-learning-footer">
      {after && <ProductAction busy={working} disabled={offline} onClick={() => openPage(null)}>{t('First page')}</ProductAction>}
      {!unavailable && query.data?.nextCursor && <ProductAction busy={working} disabled={offline} onClick={() => openPage(query.data.nextCursor)}>{t('Next page')}</ProductAction>}
    </footer>}
    {notice && <div role={notice.error ? 'alert' : 'status'}><p>{notice.text}</p>
      <RequestReference id={notice.requestId} locale={locale} /></div>}
  </ProductPanel>;
  return disclosureTitle ? <WorkspaceDetails title={disclosureTitle} className="v-learning-options">
    {history}
  </WorkspaceDetails> : history;
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createLearningClosure, listRecentLearning } from '@/services/connectedLearning';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { connectedReadState } from '@/lib/connectedReadState';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductAction from '@/components/ui/ProductAction';

const sessions = createLearningClosure(() => firebaseAuth.currentProfile()?.id);

export default function ConnectedLearningHistory({ accountId, embedded = false }) {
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
    target?.focus({ preventScroll: true });
    returnFocus.current = null;
  }, [confirmation, query.isFetching]);
  useEffect(() => {
    if (after && query.data?.items.length === 0) setAfter(null);
  }, [after, query.data]);
  const items = unavailable ? [] : query.data?.items || [];
  const loadError = errorStatus === 401
    ? t('Your session has ended. Sign in and try again.')
    : errorStatus === 403
      ? t('This learning history is not available in the current workspace.')
      : conflict
        ? t('This learning history changed. Refresh to review the latest sessions.')
        : items.length
          ? t('Could not refresh. The sessions below are from the last successful check.')
          : t('Saved learning could not be loaded. Check your connection and retry.');
  async function closeSession() {
    if (!confirmation || lock.current || unavailable) return;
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
      const row = latest.data?.items.find(item => item.id === id);
      setConfirmation(null);
      setNotice({ text: row?.status === 'cancelled' ? t('Learning session closed.') : t('Refresh your sessions to see the latest status.') });
    } catch (error) {
      if ([401, 403, 404, 409].includes(error.status)) {
        await query.refetch();
        setConfirmation(null);
      }
      setNotice({ error: true, text: error.status === 409
        ? t('This session changed on another device. Review it before closing it.')
        : t('Could not confirm the session was closed. Refresh or try again.') });
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }

  const formatter = new Intl.DateTimeFormat(locale === 'en' ? undefined : locale, { dateStyle: 'medium', timeStyle: 'short' });
  const archiveDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const Heading = embedded ? 'h2' : 'h1';
  return <ProductPanel aria-labelledby="saved-learning-heading" className="v-saved-learning" lang={locale}>
    <Heading id="saved-learning-heading" ref={headingFocus} tabIndex={-1} className="text-2xl font-semibold">{t('Saved learning')}</Heading>
    <p className="mt-2 v-muted">{t('These sessions come from your account. They refresh while this page is open.')}</p>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Link className="v-button" to="/dashboard/learn/sources">{t('Learning library')}</Link>
      {!denied && <ProductAction busy={working || query.isFetching && !query.isPaused} onClick={() => query.refetch()}>{query.isFetching && !query.isPaused ? t('Checking…') : t('Refresh sessions')}</ProductAction>}
      {errorStatus === 401 && <ProductAction to="/login">{t('Sign in')}</ProductAction>}
      {errorStatus === 403 && <ProductAction to="/dashboard/workspaces">{t('Workspaces')}</ProductAction>}
      {after && <ProductAction busy={working} onClick={() => { setConfirmation(null); setAfter(null); }}>{t('First page')}</ProductAction>}
    </div>
    {readState === 'pending' && <p role="status" className="mt-4">{t('Checking your saved sessions…')}</p>}
    {query.isPaused && <p role="status" className="mt-4">{t(items.length ? 'Could not refresh. The sessions below are from the last successful check.' : 'Reconnect to check your saved learning.')}</p>}
    {query.isError && !query.isPaused && <p role="alert" className="mt-4 text-[var(--v-error)]">{loadError}</p>}
    {(readState === 'ready' || readState === 'paused-with-data') && items.length === 0 && <p className="mt-4">{t('There are no saved learning sessions for this account yet.')}</p>}
    {items.length > 0 && <ul className="mt-4 divide-y">
      {items.map(item => <li className="py-4" key={item.id}>
        {item.title
          ? <Link className="v-action-link font-medium break-words" to={'/dashboard/learn?' + new URLSearchParams({ session: item.id })}>{item.title}</Link>
          : <p className="font-medium break-words">{item.concept}</p>}
        <p className="mt-1 text-sm v-muted">{item.status === 'completed' ? deviceTransferCopy(locale, 'Earlier completed lesson')
          : item.archivedExample ? t('Earlier example') : item.status === 'cancelled' ? t('Closed') : item.phase === 'check_passed' ? t('Check passed') : item.phase === 'review_suggested' ? t('Review suggested') : t('In progress')} · <time dateTime={item.updatedAt}>
          {(item.status === 'completed' ? archiveDate : formatter).format(new Date(item.updatedAt))}
        </time></p>
        {item.status === 'active' && confirmation?.id !== item.id &&
          <ProductAction className="mt-3" busy={working}
            ref={node => { if (node) closeTriggers.current.set(item.id, node); else closeTriggers.current.delete(item.id); }}
            onClick={() => { returnFocus.current = item.id; setConfirmation({ id: item.id, commandId: crypto.randomUUID() }); setNotice(null); }}>{t('Close session')}</ProductAction>}
        {item.status === 'active' && confirmation?.id === item.id && <div className="mt-3">
          <p>{t('Close this session? Its past learning history will stay in your account.')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <ProductAction ref={confirmFocus} busy={working} onClick={closeSession}>{working ? t('Closing…') : t('Confirm close')}</ProductAction>
            <ProductAction busy={working} onClick={() => setConfirmation(null)}>{t('Keep open')}</ProductAction>
          </div>
        </div>}
      </li>)}
    </ul>}
    {!unavailable && query.data?.nextCursor && <ProductAction className="mt-4" busy={working} onClick={() => { setConfirmation(null); setAfter(query.data.nextCursor); }}>{t('Next page')}</ProductAction>}
    {notice && <p className="mt-4" role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </ProductPanel>;
}

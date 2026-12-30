import { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useQueryReconnect } from '@/hooks/useQueryReconnect';
import { WorkspaceWriteContext } from '@/lib/workspaceWrites';
import { useAuth } from '@/lib/AuthContext';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { recoveryText } from '@/lib/readRecovery';
import RequestReference from '@/components/ui/RequestReference';
import { classroomCopy } from '@/lib/classroomCopy';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductAction from '@/components/ui/ProductAction';
import { guardianAccessLost, guardianClient, guardianKey, guardianRoute, guardianSelection, loadGuardianPage } from '@/services/guardianClient';
import GuardianConnections, { displayDate } from './GuardianConnections';
import GuardianReports from './GuardianReports';
import './guardian-workspace.css';
import './role-detail.css';
import { privateRead } from '@/lib/privateRead';
const headings = { links: 'Connections', children: 'Your children', reports: 'Their learning, in context', notifications: 'Family updates' };
const descriptions = { links: 'Manage who can see your fixed learning reports.', children: 'Reports shared through a verified connection.',
  reports: '', notifications: 'Shared reports and changes to your connections.' };

function GuardianNotifications({ data: { list }, selection, locale, client, action, changed }) {
  const t = accountUpdatesCopy(locale);
  const mark = id => action.run('notice:' + id, async commandId => {
    await client.markRead({ id, commandId });
    await changed();
  });
  return <ProductPanel className="grid min-w-0 gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label={t('Notification filter')} className="flex flex-wrap gap-2">
        {['all','unread'].map(filter => <ProductAction key={filter} to={guardianRoute('notifications', { filter })}
          variant={selection.filter === filter ? 'primary' : 'secondary'} aria-current={selection.filter === filter ? 'page' : undefined}>
          {t(filter === 'all' ? 'All' : 'Unread')}
        </ProductAction>)}
      </nav>
      <ProductAction busy={action.pending} disabled={!list.items.some(row => !row.readAt)} onClick={() => mark(null)}>{t('Mark all as read')}</ProductAction>
    </div>
    {list.items.length ? <ul className="grid gap-3">
      {list.items.map(row => <li key={row.id} className="grid gap-3 rounded-xl border border-[var(--v-border)] p-4">
        <div className="flex flex-wrap justify-between gap-3">
          <h2 className="font-semibold">{t(row.event === 'shared' ? 'A learning report was shared' : 'Report sharing ended')}</h2>
          <time className="v-muted text-sm" dateTime={row.createdAt}>{displayDate(locale, row.createdAt)}</time>
        </div>
        <div className="flex flex-wrap gap-2">
          <ProductAction to={guardianRoute('reports', { child: row.linkId, period: row.snapshotId })}>
            {t(row.event === 'shared' ? 'Open report' : 'View sharing status')}
          </ProductAction>
          {!row.readAt && <ProductAction variant="quiet" disabled={action.pending} onClick={() => mark(row.id)}>{t('Mark as read')}</ProductAction>}
        </div>
      </li>)}
    </ul> : <p className="v-muted">{t(selection.filter === 'unread' ? 'You have no unread family updates.' : 'No family updates yet.')}</p>}
    <div className="flex flex-wrap gap-2">
      {selection.after && <ProductAction to={guardianRoute('notifications', { filter: selection.filter })}>{t('Latest notifications')}</ProductAction>}
      {list.next && <ProductAction to={guardianRoute('notifications', { filter: selection.filter, after: list.next })}>{t('Older notifications')}</ProductAction>}
    </div>
  </ProductPanel>;
}

export default function AccountGuardian({ mode, children }) {
  const { ctx } = useWorkspace();
  const { user } = useAuth();
  return ctx && <GuardianPage key={ctx.personId + ':' + ctx.workspaceId + ':' + mode} context={ctx} account={user} mode={mode}>{children}</GuardianPage>;
}

function GuardianPage({ context: { personId, workspaceId, locale }, account, mode, children }) {
  const [search] = useSearchParams();
  const selection = guardianSelection(search);
  const cache = useQueryClient();
  const action = useCareerAction();
  const client = useMemo(() => guardianClient(personId, workspaceId, () => firebaseAuth.currentProfile()?.id), [personId, workspaceId]);
  const reports = mode === 'reports';
  const connections = mode === 'links' && account.identity === 'student';
  const t = connections ? classroomCopy(locale) : mode === 'notifications' ? accountUpdatesCopy(locale) : key => key;
  const key = guardianKey(personId, workspaceId, mode, selection);
  const page = useQuery({ queryKey: key,
    queryFn: privateRead(guardianAccessLost, ({ signal }) => loadGuardianPage(client, mode, selection, account, signal)),
    placeholderData: previous => {
      const selected = previous?.report;
      if (reports && selected?.report && selected.link.id === selection.child &&
          selected.report.id === selection.period && (!selection.question || previous.question?.id === selection.question)) return previous;
      return undefined;
    },
    ...((reports || connections) && { gcTime: 0 }),
    retry: false, retryOnMount: false, staleTime: 0, refetchOnWindowFocus: query => query.state.error?.retryAt > Date.now() ? false : 'always',
    refetchOnReconnect: !reports && !connections, refetchInterval: query => query.state.error ? false : 15000 });
  const { offline, rechecking, refresh } = useQueryReconnect(page.refetch, reports || connections, JSON.stringify(key));
  const denied = guardianAccessLost(page.error);
  const data = page.error && ((!reports && !connections) || denied) ? null : page.data;
  const closedLink = data?.report?.link.state === 'closed' ? data.report.link.id : null;
  const writeStatus = offline ? 'offline' : page.error && !page.isFetching ? 'retry'
    : rechecking || page.error || page.isPlaceholderData ? 'checking' : 'ready';
  const changed = () => cache.invalidateQueries({ queryKey: ['account', personId, 'guardian', workspaceId] });

  useEffect(() => {
    if (!closedLink) return;
    cache.removeQueries({ queryKey: ['account', personId, 'guardian', workspaceId, 'reports'], type: 'inactive',
      predicate: query => query.state.data?.report?.link.id === closedLink });
  }, [cache, closedLink, personId, workspaceId]);
  const problem = useRef(null);
  useEffect(() => {
    if (connections && action.notice) problem.current?.focus();
  }, [connections, action.notice, action.requestId]);
  const locked = connections && writeStatus !== 'ready';
  const returnToList = selection.review || selection.after || selection.child;
  const recoveryTitle = connections ? t(denied ? 'This sharing request is unavailable' : 'Couldn’t check your connections')
    : recoveryText(locale, mode === 'notifications' ? 'notifications' : 'sharing');
  return <div className={connections ? 'v-page v-guardian-flow v-connections-page' : 'v-page v-guardian-flow grid min-w-0 gap-4'}
    data-children={mode === 'children' || undefined}
    lang={connections || mode === 'notifications' ? locale : 'en'}>
    <header className="grid gap-2">
      <h1 className="v-title">{t(headings[mode])}</h1>
      {!connections && descriptions[mode] && (mode !== 'children' || Boolean(data?.list?.items.length)) &&
        <p className="v-muted">{t(descriptions[mode])}</p>}
      {mode === 'reports' && <ProductAction variant="quiet" className="justify-self-start" to={guardianRoute('children')}>View children</ProductAction>}
      {mode === 'links' && account.account_features?.admission && <ProductAction variant="quiet" className="justify-self-start"
        to="/onboarding/verification">{t('Verify a student account')}</ProductAction>}
    </header>
    {action.notice && <div className="v-notice v-error" role="alert" tabIndex={-1} ref={problem}>
      <p>{t(action.notice)}</p><RequestReference id={action.requestId} locale={locale} />
    </div>}
    {(!data || locked) && (page.error || offline || page.isPaused
      ? <ReadRecovery error={page.error} offline={offline || page.isPaused} blocked={denied}
        item={Boolean(returnToList)} title={recoveryTitle} busy={page.isFetching} onRetry={refresh}
        alternative={returnToList ? { to: guardianRoute('links'), label: classroomCopy(locale)('Back to connections') } : undefined} />
      : !data ? <WorkspaceSkeleton label={t(connections ? 'Checking your connections…' : 'Opening your family workspace…')} />
        : <p role="status" className="v-muted">{t('Checking your connections…')}</p>)}
    {reports && data?.report?.report && writeStatus !== 'ready' && <ProductPanel className="grid min-w-0 gap-2">
      <p role="status">{writeStatus === 'offline' ? 'You are offline. Reconnect to save changes to this report.'
        : writeStatus === 'retry' ? 'Your report could not be checked. Try again before making changes.' : 'Checking whether this report is still shared…'}</p>
      {writeStatus === 'retry' && <RetryRead className="justify-self-start" busy={page.isFetching}
        error={page.error} locale={locale} onRetry={refresh} />}
    </ProductPanel>}
    {data && (reports ? <WorkspaceWriteContext.Provider value={writeStatus}>
      <GuardianReports page={data} {...{ client, selection, locale, action, changed }} />
    </WorkspaceWriteContext.Provider>
      : mode === 'notifications' ? <GuardianNotifications {...{ data, selection, locale, client, action, changed }} />
      : <GuardianConnections key={selection.after || selection.review || mode} {...{ data, mode, account, locale, client, action, changed, selection, locked }} />)}
    {children}
  </div>;
}

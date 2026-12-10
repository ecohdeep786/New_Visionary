import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useQueryReconnect } from '@/hooks/useQueryReconnect';
import { WorkspaceWriteContext } from '@/lib/workspaceWrites';
import { useAuth } from '@/lib/AuthContext';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductPanel from '@/components/ui/ProductPanel';
import ProductAction from '@/components/ui/ProductAction';
import { guardianAccessLost, guardianClient, guardianKey, guardianRoute, guardianSelection, loadGuardianPage } from '@/services/guardianClient';
import GuardianConnections, { displayDate } from './GuardianConnections';
import GuardianReports from './GuardianReports';
import './guardian-workspace.css';

const headings = { links: 'Connections', children: 'Your children', reports: 'Their learning, in context', notifications: 'Family updates' };
const descriptions = { links: 'Manage who can see your fixed learning reports.', children: 'Reports shared through a verified connection.',
  reports: '', notifications: 'Shared reports and changes to your connections.' };

function GuardianNotifications({ data: { list }, selection, locale, client, action, changed }) {
  const mark = id => action.run('notice:' + id, async commandId => {
    await client.markRead({ id, commandId });
    await changed();
  });
  return <ProductPanel className="grid min-w-0 gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Notification filter" className="flex flex-wrap gap-2">
        {['all','unread'].map(filter => <ProductAction key={filter} to={guardianRoute('notifications', { filter })}
          variant={selection.filter === filter ? 'primary' : 'secondary'} aria-current={selection.filter === filter ? 'page' : undefined}>
          {filter === 'all' ? 'All' : 'Unread'}
        </ProductAction>)}
      </nav>
      <ProductAction busy={action.pending} disabled={!list.items.some(row => !row.readAt)} onClick={() => mark(null)}>Mark all as read</ProductAction>
    </div>
    {list.items.length ? <ul className="grid gap-3">
      {list.items.map(row => <li key={row.id} className="grid gap-3 rounded-xl border border-[var(--v-border)] p-4">
        <div className="flex flex-wrap justify-between gap-3">
          <h2 className="font-semibold">{row.event === 'shared' ? 'A learning report was shared' : 'Report sharing ended'}</h2>
          <time className="v-muted text-sm" dateTime={row.createdAt}>{displayDate(locale, row.createdAt)}</time>
        </div>
        <div className="flex flex-wrap gap-2">
          <ProductAction to={guardianRoute('reports', { child: row.linkId, period: row.snapshotId })}>
            {row.event === 'shared' ? 'Open report' : 'View sharing status'}
          </ProductAction>
          {!row.readAt && <ProductAction variant="quiet" disabled={action.pending} onClick={() => mark(row.id)}>Mark as read</ProductAction>}
        </div>
      </li>)}
    </ul> : <p className="v-muted">{selection.filter === 'unread' ? 'You have no unread family updates.' : 'No family updates yet.'}</p>}
    <div className="flex flex-wrap gap-2">
      {selection.after && <ProductAction to={guardianRoute('notifications', { filter: selection.filter })}>Newest updates</ProductAction>}
      {list.next && <ProductAction to={guardianRoute('notifications', { filter: selection.filter, after: list.next })}>Older updates</ProductAction>}
    </div>
  </ProductPanel>;
}

export default function AccountGuardian({ mode }) {
  const { ctx } = useWorkspace();
  const { user } = useAuth();
  return ctx && <GuardianPage key={ctx.personId + ':' + ctx.workspaceId + ':' + mode} context={ctx} account={user} mode={mode} />;
}

function GuardianPage({ context: { personId, workspaceId, locale }, account, mode }) {
  const [search] = useSearchParams();
  const selection = guardianSelection(search);
  const cache = useQueryClient();
  const action = useCareerAction();
  const client = useMemo(() => guardianClient(personId, workspaceId, () => firebaseAuth.currentProfile()?.id), [personId, workspaceId]);
  const reports = mode === 'reports';
  const key = guardianKey(personId, workspaceId, mode, selection);
  const page = useQuery({ queryKey: key,
    queryFn: ({ signal }) => loadGuardianPage(client, mode, selection, account, signal),
    placeholderData: previous => {
      const selected = previous?.report;
      if (reports && selected?.report && selected.link.id === selection.child &&
          selected.report.id === selection.period && (!selection.question || previous.question?.id === selection.question)) return previous;
      return undefined;
    },
    ...(reports && { gcTime: 0 }),
    retry: false, retryOnMount: false, staleTime: 0, refetchOnWindowFocus: 'always',
    refetchOnReconnect: !reports, refetchInterval: 15000 });
  const { offline, rechecking, refresh } = useQueryReconnect(page.refetch, reports, JSON.stringify(key));
  const denied = guardianAccessLost(page.error);
  const data = page.error && (!reports || denied) ? null : page.data;
  const closedLink = data?.report?.link.state === 'closed' ? data.report.link.id : null;
  const writeStatus = offline ? 'offline' : page.error && !page.isFetching ? 'retry'
    : rechecking || page.error || page.isPlaceholderData ? 'checking' : 'ready';
  const changed = () => cache.invalidateQueries({ queryKey: ['account', personId, 'guardian', workspaceId] });

  useEffect(() => {
    if (!closedLink) return;
    cache.removeQueries({ queryKey: ['account', personId, 'guardian', workspaceId, 'reports'], type: 'inactive',
      predicate: query => query.state.data?.report?.link.id === closedLink });
  }, [cache, closedLink, personId, workspaceId]);
  return <div className="v-page v-guardian-flow grid min-w-0 gap-4" lang="en">
    <header className="grid gap-2">
      <h1 className="v-title">{headings[mode]}</h1>
      {descriptions[mode] && <p className="v-muted">{descriptions[mode]}</p>}
      {mode === 'reports' && <ProductAction variant="quiet" className="justify-self-start" to={guardianRoute('children')}>View children</ProductAction>}
      {mode === 'links' && account.account_features?.admission && <ProductAction variant="quiet" className="justify-self-start"
        to="/onboarding/verification">Verify a student account</ProductAction>}
    </header>
    {action.notice && <p role="alert" className="v-notice v-error">{action.notice}</p>}
    {!data && <ProductPanel className="grid gap-3" role="status">
      <p>{denied ? 'This sharing record is unavailable.' : reports && offline ? 'Reconnect to open your shared report.'
        : page.error ? 'Your sharing records could not be checked.' : 'Opening your family workspace…'}</p>
      {page.error && <div className="flex flex-wrap gap-2">
        <ProductAction disabled={reports && offline} onClick={() => reports ? refresh() : page.refetch()}>Try again</ProductAction>
        {selection.review && <ProductAction to={guardianRoute('links')}>Return to connections</ProductAction>}
      </div>}
    </ProductPanel>}
    {reports && data?.report?.report && writeStatus !== 'ready' && <ProductPanel className="grid min-w-0 gap-2">
      <p role="status">{writeStatus === 'offline' ? 'You are offline. Reconnect to save changes to this report.'
        : writeStatus === 'retry' ? 'Your report could not be checked. Try again before making changes.' : 'Checking whether this report is still shared…'}</p>
      {writeStatus === 'retry' && <ProductAction className="justify-self-start" busy={page.isFetching}
        onClick={refresh}>Try again</ProductAction>}
    </ProductPanel>}
    {data && (reports ? <WorkspaceWriteContext.Provider value={writeStatus}>
      <GuardianReports page={data} {...{ client, selection, locale, action, changed }} />
    </WorkspaceWriteContext.Provider>
      : mode === 'notifications' ? <GuardianNotifications {...{ data, selection, locale, client, action, changed }} />
      : <GuardianConnections {...{ data, mode, account, locale, client, action, changed, selection }} />)}
  </div>;
}

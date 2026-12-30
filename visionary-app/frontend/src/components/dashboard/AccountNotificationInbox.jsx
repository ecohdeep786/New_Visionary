import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Bell, ClipboardCheck, FileCheck2, MessageSquareText } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import { StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { recoveryText } from '@/lib/readRecovery';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useAccountUpdatePosition } from '@/hooks/useAccountUpdatePosition';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { accountUpdatesClient, inboxKey, inboxSelection, notificationKinds, updatesAccessLost, updatesURL } from '@/services/accountUpdatesClient';
import { privateRead } from '@/lib/privateRead';
const path = '/dashboard/notifications';
const eventIcons = { classwork_submitted: FileCheck2, classwork_returned: MessageSquareText, classwork_graded: ClipboardCheck };
function EventMark({ kind }) {
  const Icon = eventIcons[kind] ?? ClipboardCheck;
  return <span className="v-inbox-mark" data-kind={kind} aria-hidden="true"><Icon size={21} strokeWidth={1.75} /></span>;
}
const labelForDate = (locale, value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));

export default function AccountNotificationInbox() {
  const { ctx } = useWorkspace();
  return ctx && <Inbox key={ctx.personId} context={ctx} />;
}

function Inbox({ context: { locale, personId } }) {
  const [search] = useSearchParams();
  const selection = useMemo(() => inboxSelection(search), [search]);
  const client = useMemo(() => accountUpdatesClient(personId, () => firebaseAuth.currentProfile()?.id), [personId]);
  // All and Unread have separate list keys but share one saved position.
  // A previous list's revision cannot seed the next position write.
  const queryFn = useMemo(() => {
    let confirmed = false;
    return privateRead(error => !confirmed || updatesAccessLost(error), async ({ signal }) => {
      const result = await client.inbox(selection, signal);
      confirmed = true;
      return result;
    });
  }, [client, selection]);
  const query = useQuery({ queryKey: inboxKey(personId, selection),
    staleTime: 0, gcTime: 0,
    queryFn, retry: false, retryOnMount: false,
    refetchInterval: current => current.state.error ? false : 15000,
    refetchOnWindowFocus: current => !current.state.error });
  const t = accountUpdatesCopy(locale);
  // The first server-rendered list may outlive its observer. On re-entry
  // wait for the new revision without interrupting subsequent background reads.
  const entering = !query.isFetchedAfterMount && (query.isFetching || query.isPaused);
  const data = entering || updatesAccessLost(query.error) ? null : query.data;
  return <div className="v-page v-inbox-page grid gap-5" lang={locale}>
    <header><h1 className="v-title">{t('Notifications')}</h1></header>
    {data ? <InboxView key={JSON.stringify(data.page)} {...{ client, data, t, locale, personId }} />
      : query.error || query.isPaused ? <ReadRecovery error={query.error} offline={query.isPaused}
        title={recoveryText(locale, 'notifications')} busy={query.isFetching} onRetry={() => query.refetch()}
        alternative={selection.after || selection.filter ? { to: '/dashboard/notifications', label: t('Notifications') } : undefined} />
        : <WorkspaceSkeleton label={t('Checking your account…')} />}
    {data && query.error && <div className="v-notice" role="status">
      <p>{t('Your account records could not be refreshed.')}</p>
      <RequestReference id={query.error.requestId} locale={locale} />
      {!query.isPaused && <RetryRead error={query.error} busy={query.isFetching} locale={locale} onRetry={() => query.refetch()} />}
    </div>}
  </div>;
}

function InboxView({ client, data, t, locale, personId }) {
  const { active, workspaces, selectWorkspace } = useWorkspace();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const action = useCareerAction();
  const position = useAccountUpdatePosition(client, 'notifications', data.saved, data.page);
  const changed = () => cache.invalidateQueries({ queryKey: ['account', personId, 'notifications'] });
  function mark(row, open = false) {
    return action.run((open ? 'open:' : 'read:') + row.id, async commandId => {
      if (open && row.workspaceId !== active.id && !await selectWorkspace(row.workspaceId)) {
        throw Error(t('This workspace is unavailable.'));
      }
      if (!row.readAt) await client.mark(row.id, commandId);
      if (open) navigate(row.href);
      if (!row.readAt) await changed();
    });
  }
  return <ProductPanel className="v-inbox-panel grid min-w-0 gap-4" aria-label={t('Notification inbox')}>
    <div className="v-inbox-toolbar flex flex-wrap items-center justify-between gap-3">
      <nav className="v-view-switcher" aria-label={t('Notification filter')}>
        {['all', 'unread'].map(filter => <ProductAction key={filter} to={updatesURL(path, { filter })}
          variant="quiet" aria-current={data.page.filter === filter ? 'page' : undefined}>
          {t(filter === 'all' ? 'All' : 'Unread')}
        </ProductAction>)}
      </nav>
      <span className="v-inbox-count text-sm v-muted" role="status">{t('{count} unread', { count: data.unread })}</span>
      {data.unread > 0 && <ProductAction variant="quiet" disabled={!data.through} busy={action.pending}
        onClick={() => action.run('all:' + data.through, async commandId => { await client.markAll(data.through, commandId); await changed(); })}>
        {t('Mark all as read')}
      </ProductAction>}
    </div>
    {action.notice && <div className="v-notice v-error" role="alert">
      <p>{t(action.notice)}</p>
      <RequestReference id={action.requestId} locale={locale} />
    </div>}
    {position.failure && <p className="flex flex-wrap items-center gap-3 v-muted text-sm" role="status">
      {t('This view could not be saved.')} <ProductAction variant="quiet" onClick={position.retry}>{t('Try again')}</ProductAction>
    </p>}
    <div ref={position.box} onScroll={position.onScroll} className="max-h-[min(64vh,46rem)] overflow-y-auto">
      {data.items.length ? <ul className="v-inbox-list">
        {data.items.map(row => <li key={row.id} className="v-inbox-row" data-unread={!row.readAt || undefined}>
          <div className="v-inbox-head">
            <EventMark kind={row.kind} />
            <div className="v-inbox-copy">
              <p className="v-inbox-meta">{t(notificationKinds[row.kind])}{!row.readAt && <> · {t('Unread')}</>}</p>
              <h2 className="v-inbox-title">{row.assignmentTitle}</h2>
              <p className="v-inbox-meta">{row.className}</p>
            </div>
            <time className="v-inbox-date" dateTime={row.createdAt}>{labelForDate(locale, row.createdAt)}</time>
          </div>
          <div className="v-inbox-actions">
            <ProductAction to={row.workspaceId === active.id ? row.href : undefined} variant="quiet"
              disabled={action.pending || !workspaces.some(workspace => workspace.id === row.workspaceId)}
              onClick={event => { event.preventDefault(); void mark(row, true); }}
              aria-label={t('Open assignment') + ' · ' + row.assignmentTitle}>{t('Open assignment')}<ArrowUpRight size={16} aria-hidden="true" /></ProductAction>
            {!row.readAt && <ProductAction variant="quiet" disabled={action.pending} onClick={() => mark(row)}>{t('Mark as read')}</ProductAction>}
          </div>
        </li>)}
      </ul> : <StateMessage icon={Bell} title={t(data.page.filter === 'unread' ? 'You have no unread notifications.' : 'No notifications yet.')} />}
    </div>
    <div className="v-inbox-pagination flex flex-wrap gap-2">
      {data.page.after && <ProductAction variant="quiet" to={updatesURL(path, { filter: data.page.filter })}>{t('Latest notifications')}</ProductAction>}
      {data.next && <ProductAction variant="quiet" to={updatesURL(path, { filter: data.page.filter, after: data.next })}>{t('Older notifications')}</ProductAction>}
    </div>
  </ProductPanel>;
}

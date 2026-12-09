import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import RequestReference from '@/components/ui/RequestReference';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useCareerAction } from '@/hooks/useCareerAction';
import { useAccountUpdatePosition } from '@/hooks/useAccountUpdatePosition';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { accountUpdatesClient, inboxKey, inboxSelection, notificationKinds, updatesAccessLost, updatesURL } from '@/services/accountUpdatesClient';

const path = '/dashboard/notifications';
const labelForDate = (locale, value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));

export default function AccountNotificationInbox() {
  const { ctx } = useWorkspace();
  return ctx && <Inbox key={ctx.personId} context={ctx} />;
}

function Inbox({ context: { locale, personId } }) {
  const [search] = useSearchParams();
  const selection = inboxSelection(search);
  const client = useMemo(() => accountUpdatesClient(personId, () => firebaseAuth.currentProfile()?.id), [personId]);
  const query = useQuery({ queryKey: inboxKey(personId, selection),
    queryFn: ({ signal }) => client.inbox(selection, signal), retry: false, retryOnMount: false, refetchInterval: 15000 });
  const t = accountUpdatesCopy(locale);
  const data = updatesAccessLost(query.error) ? null : query.data;
  return <div className="v-page grid gap-5" lang={locale}>
    <header><h1 className="v-title">{t('Notifications')}</h1></header>
    {data ? <InboxView key={JSON.stringify(data.page)} {...{ client, data, t, locale, personId }} />
      : <ProductPanel className="grid gap-3" role="status">
        <p>{t(query.error ? updatesAccessLost(query.error) ? 'This account record is unavailable.' : 'Your account records could not be refreshed.' : 'Checking your account…')}</p>
        <RequestReference id={query.error?.requestId} locale={locale} />
        {query.error && <ProductAction className="justify-self-start" onClick={() => query.refetch()}>{t('Try again')}</ProductAction>}
      </ProductPanel>}
    {data && query.error && <div className="v-notice" role="status">
      <p>{t('Your account records could not be refreshed.')}</p>
      <RequestReference id={query.error.requestId} locale={locale} />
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
  return <ProductPanel className="grid min-w-0 gap-4" aria-label={t('Notification inbox')}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav className="flex gap-2" aria-label={t('Notification filter')}>
        {['all', 'unread'].map(filter => <ProductAction key={filter} to={updatesURL(path, { filter })}
          variant={data.page.filter === filter ? 'primary' : 'quiet'} aria-current={data.page.filter === filter ? 'page' : undefined}>
          {t(filter === 'all' ? 'All' : 'Unread')}
        </ProductAction>)}
      </nav>
      <span className="text-sm v-muted" role="status">{t('{count} unread', { count: data.unread })}</span>
      <ProductAction disabled={!data.unread || !data.through} busy={action.pending}
        onClick={() => action.run('all:' + data.through, async commandId => { await client.markAll(data.through, commandId); await changed(); })}>
        {t('Mark all as read')}
      </ProductAction>
    </div>
    {action.notice && <div className="v-notice v-error" role="alert">
      <p>{t(action.notice)}</p>
      <RequestReference id={action.requestId} locale={locale} />
    </div>}
    {position.failure && <p className="flex flex-wrap items-center gap-3 v-muted text-sm" role="status">
      {t('This view could not be saved.')} <ProductAction variant="quiet" onClick={position.retry}>{t('Try again')}</ProductAction>
    </p>}
    <div ref={position.box} onScroll={position.onScroll} className="max-h-[min(64vh,46rem)] overflow-y-auto">
      {data.items.length ? <ul className="grid gap-3">
        {data.items.map(row => <li key={row.id} className="min-w-0 rounded-2xl border border-[var(--v-border)] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 grid gap-1">
              <p className="text-sm v-muted">{t(notificationKinds[row.kind])}{!row.readAt && <> · {t('Unread')}</>}</p>
              <h2 className="break-words font-semibold">{row.assignmentTitle}</h2>
              <p className="text-sm v-muted break-words">{row.className}</p>
            </div>
            <time className="text-sm v-muted" dateTime={row.createdAt}>{labelForDate(locale, row.createdAt)}</time>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <ProductAction to={row.workspaceId === active.id ? row.href : undefined} variant="quiet"
              disabled={action.pending || !workspaces.some(workspace => workspace.id === row.workspaceId)}
              onClick={event => { event.preventDefault(); void mark(row, true); }}
              aria-label={t('Open assignment') + ' · ' + row.assignmentTitle}>{t('Open assignment')}<ArrowUpRight size={16} aria-hidden="true" /></ProductAction>
            {!row.readAt && <ProductAction disabled={action.pending} onClick={() => mark(row)}>{t('Mark as read')}</ProductAction>}
          </div>
        </li>)}
      </ul> : <p className="v-muted py-8 text-center">{t(data.page.filter === 'unread' ? 'You have no unread notifications.' : 'No notifications yet.')}</p>}
    </div>
    <div className="flex flex-wrap gap-2">
      {data.page.after && <ProductAction to={updatesURL(path, { filter: data.page.filter })}>{t('Latest notifications')}</ProductAction>}
      {data.next && <ProductAction to={updatesURL(path, { filter: data.page.filter, after: data.next })}>{t('Older notifications')}</ProductAction>}
    </div>
  </ProductPanel>;
}

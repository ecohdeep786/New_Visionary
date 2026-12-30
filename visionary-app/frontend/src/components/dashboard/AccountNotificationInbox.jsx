import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronRight, ClipboardCheck, FileCheck2, MailOpen, MessageSquareText } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import ProductAction from '@/components/ui/ProductAction';
import { StateMessage, WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import './notification-center.css';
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
  return <span className="notice-icon" data-kind={kind} aria-hidden="true"><Icon size={21} strokeWidth={1.75} /></span>;
}
const labelForDate = (locale, value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));

// Keep the server order and pagination. Only adjacent events for the same
// assignment, account workspace and calendar day share a heading.
export function inboxGroups(items) {
  const groups = [];
  for (const row of items) {
    const day = new Date(row.createdAt).toISOString().slice(0, 10);
    const key = JSON.stringify([row.workspaceId, row.href.split('&submission=')[0], row.className, row.assignmentTitle, day]);
    const previous = groups.at(-1);
    if (previous?.key === key) previous.rows.push(row);
    else groups.push({ key, rows: [row] });
  }
  return groups;
}

function InboxEvent({ row, earlier, active, workspaces, mark, pending, t, clock, locale }) {
  const event = t(notificationKinds[row.kind]);
  const date = labelForDate(locale, row.createdAt);
  const time = clock.format(new Date(row.createdAt));
  const identity = [row.assignmentTitle, row.className, event, date, time].join(' · ');
  return <div className="notice-event" data-unread={!row.readAt || undefined}>
    <ProductAction className="notice-open" variant="quiet"
      to={row.workspaceId === active.id ? row.href : undefined}
      disabled={pending || !workspaces.some(workspace => workspace.id === row.workspaceId)}
      onClick={e => { e.preventDefault(); void mark(row, true); }}
      aria-label={[t('Open assignment'), identity, !row.readAt && t('Unread')].filter(Boolean).join(' · ')}>
      <EventMark kind={row.kind} />
      <span className="notice-copy">
        <span className="notice-kind">{event}</span>
        {!earlier && <>
          <bdi className="notice-title">{row.assignmentTitle}</bdi>
          <bdi className="notice-class">{row.className}</bdi>
        </>}
      </span>
      <time dateTime={row.createdAt} title={date + ' · ' + time}>{earlier ? time : date}</time>
      <ChevronRight className="notice-arrow" size={16} strokeWidth={1.8} aria-hidden="true" />
    </ProductAction>
    {!row.readAt && <button type="button" className="notice-read" disabled={pending}
      title={t('Mark as read')} aria-label={t('Mark as read') + ' · ' + identity}
      onClick={() => mark(row)}><MailOpen size={19} strokeWidth={1.75} aria-hidden="true" /></button>}
  </div>;
}

function InboxGroup({ rows, ...controls }) {
  const [latest, ...earlier] = rows;
  const unread = earlier.filter(row => !row.readAt).length;
  const { t, locale } = controls;
  const numbers = new Intl.NumberFormat(locale);
  return <li className="notice-thread">
    <InboxEvent {...controls} row={latest} />
    {earlier.length > 0 && <details>
      <summary>
        <ChevronRight size={15} aria-hidden="true" />
        <span>{earlier.length === 1 ? t('1 earlier update') : t('{count} earlier updates', { count: numbers.format(earlier.length) })}</span>
        {unread > 0 && <span className="notice-unread">{t('{count} unread', { count: numbers.format(unread) })}</span>}
      </summary>
      {earlier.map(row => <InboxEvent key={row.id} {...controls} row={row} earlier />)}
    </details>}
  </li>;
}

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
  const clock = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: 'UTC' });
  const total = new Intl.NumberFormat(locale).format(data.unread);
  return <section className="notification-center" aria-label={t('Notification inbox')}>
    <div className="notice-toolbar">
      <nav className="v-view-switcher" aria-label={t('Notification filter')}>
        {['all', 'unread'].map(filter => <ProductAction key={filter} to={updatesURL(path, { filter })}
          variant="quiet" aria-current={data.page.filter === filter ? 'page' : undefined}>
          {t(filter === 'all' ? 'All' : 'Unread')}
          {filter === 'unread' && data.unread > 0 && <span className="notice-total" aria-hidden="true">{total}</span>}
        </ProductAction>)}
      </nav>
      <span className="sr-only" role="status">{t('{count} unread', { count: total })}</span>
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
    <div ref={position.box} onScroll={position.onScroll} className="notice-scroll">
      {data.items.length ? <ul className="notice-list">
        {inboxGroups(data.items).map(({ rows }) => <InboxGroup key={rows[0].id} rows={rows}
          {...{ active, workspaces, mark, t, locale, clock }} pending={action.pending} />)}
      </ul> : <StateMessage icon={Bell} title={t(data.page.filter === 'unread' ? 'You have no unread notifications.' : 'No notifications yet.')} />}
    </div>
    <div className="v-inbox-pagination flex flex-wrap gap-2">
      {data.page.after && <ProductAction variant="quiet" to={updatesURL(path, { filter: data.page.filter })}>{t('Latest notifications')}</ProductAction>}
      {data.next && <ProductAction variant="quiet" to={updatesURL(path, { filter: data.page.filter, after: data.next })}>{t('Older notifications')}</ProductAction>}
    </div>
  </section>;
}

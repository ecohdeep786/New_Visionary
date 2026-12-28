import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useWorkspace } from '@/hooks/useWorkspace';
import { accountUpdatesCopy } from '@/lib/accountUpdatesCopy';
import { organizationCopy } from '@/lib/organizationCopy';
import { auditActions } from '@/services/organizationClient';
import { noticeTarget, organizationInboxAccess, organizationNoticeKey, organizationNoticeLink, organizationNoticeSelection,
  organizationNoticeSummaryKey, organizationNotificationsClient, organizationNotificationUnavailable } from '@/services/organizationNotificationsClient';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { recoveryText } from '@/lib/readRecovery';
import { privateRead } from '@/lib/privateRead';
const account = () => firebaseAuth.currentProfile()?.id;
const stamp = (locale, value) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value));
const clearView = { after: null, selectedId: null, scrollTop: 0 };

export default function AccountOrganizationNotifications() {
  const { ctx: { locale, personId, workspaceId }, active } = useWorkspace();
  const t = (key, values) => organizationCopy(locale, key, values);
  if (!organizationInboxAccess(active)) return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t('Organization updates')}</h1></header>
    <ReadRecovery blocked title={recoveryText(locale, 'notifications')}
      detail={t('Choose an approved organization workspace with administrator access.')}
      alternative={{ to: '/dashboard/workspaces', label: t('Workspaces') }} />
  </div>;
  return <OrganizationInbox key={personId + ':' + workspaceId} {...{ locale, personId, workspaceId }} />;
}

function OrganizationInbox({ locale, personId, workspaceId }) {
  const [params] = useSearchParams();
  const selection = useMemo(() => organizationNoticeSelection(params), [params]);
  const client = useMemo(() => organizationNotificationsClient(personId, workspaceId, account), [personId, workspaceId]);
  const key = organizationNoticeKey(personId, workspaceId, selection);
  const query = useQuery({ queryKey: key, queryFn: privateRead(organizationNotificationUnavailable, ({ signal }) => client.list(selection, signal)),
    refetchInterval: current => current.state.error ? false : 15000, retry: false, retryOnMount: false });
  const unavailable = organizationNotificationUnavailable(query.error);
  const value = unavailable ? null : query.data;
  const t = (key, values) => organizationCopy(locale, key, values);
  return <div className="v-page" lang={locale}>
    <header><h1 className="v-title">{t('Organization updates')}</h1>
      {value && <p className="v-muted mt-2">{value.workspaceName}</p>}</header>
    {value ? <InboxView {...{ value, client, selection, personId, workspaceId, locale, t }} refresh={query.refetch} refreshError={query.error} /> :
      query.isError || query.isPaused ? <ReadRecovery error={query.error} offline={query.isPaused} item={Boolean(selection)}
        title={recoveryText(locale, 'notifications')} detail={query.error?.status === 409
          ? t('Refresh organization notifications to reopen the saved view.') : unavailable && !selection
            ? t('Choose an approved organization workspace with administrator access.') : undefined}
        alternative={selection ? { to: organizationNoticeLink(null), label: t('Load saved view') }
          : { to: '/dashboard/workspaces', label: t('Workspaces') }}
        onRetry={() => query.refetch()} retryLabel={t('Refresh updates')} busy={query.isFetching} />
        : <WorkspaceSkeleton label={t('Loading organization records…')} />}
  </div>;
}

function InboxView({ value, client, selection, personId, workspaceId, locale, t, refresh, refreshError }) {
  const copy = accountUpdatesCopy(locale);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState(null);
  const [retry, setRetry] = useState(null);
  const operation = useRef(null);
  const list = useRef(null);
  const detail = useRef(null);
  const focusDetail = useRef(false);
  const scrollTimer = useRef(null);
  const { page, saved, selected } = value;
  const pageLink = organizationNoticeLink(page);
  const blocked = pending || retry !== null;
  useEffect(() => () => { operation.current?.abort(); clearTimeout(scrollTimer.current); }, []);

  useEffect(() => {
    if (!selection && !value.recovered && (page.after || page.selectedId || page.filter !== 'all')) {
      cache.setQueryData(organizationNoticeKey(personId, workspaceId, page), value);
      navigate(pageLink, { replace: true, preventScrollReset: true });
    }
  }, [cache, navigate, page, pageLink, personId, selection, value, workspaceId]);

  useEffect(() => {
    if (list.current && list.current.dataset.view !== pageLink) {
      list.current.dataset.view = pageLink;
      list.current.scrollTop = page.scrollTop;
    }
    if (focusDetail.current && selected && detail.current) {
      focusDetail.current = false;
      detail.current.focus();
    }
  }, [pageLink, page.scrollTop, selected]);

  function invalidateSummary(data) {
    cache.setQueryData(organizationNoticeSummaryKey(personId, workspaceId), {
      version: data.version, uid: data.uid, workspaceId: data.workspaceId, through: data.through, unread: data.unread,
    });
  }

  async function send(command, quiet = false) {
    if (operation.current || quiet && !navigator.onLine) return;
    clearTimeout(scrollTimer.current);
    const controller = new AbortController();
    operation.current = controller;
    setPending(true);
    if (!quiet) setNotice(null);
    try {
      await client.command(command, controller.signal);
      const moves = !quiet && Boolean(command.position);
      const updated = await client.list(moves ? null : selection, controller.signal);
      invalidateSummary(updated);
      if (moves) {
        cache.setQueryData(organizationNoticeKey(personId, workspaceId, null), updated);
        cache.setQueryData(organizationNoticeKey(personId, workspaceId, updated.page), updated);
        focusDetail.current = command.action === 'open' && updated.selected?.id === command.position.selectedId;
        navigate(organizationNoticeLink(updated.page), { replace: true, preventScrollReset: true });
      } else cache.setQueryData(organizationNoticeKey(personId, workspaceId, selection), updated);
      setRetry(null);
      if (command.action === 'read' || command.action === 'read-all') setNotice({ text: 'Notifications marked as read.' });
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([400,401,403,404,409].includes(error?.status)) {
        setRetry(null);
        if (!quiet) setNotice({ text: 'Refresh organization notifications to reopen the saved view.', failed: true });
        await refresh();
      } else if (!quiet) {
        setRetry(command);
        setNotice({ text: 'The change could not be confirmed. Try again.', failed: true });
      } else {
        setNotice({ text: 'This view could not be saved.', failed: true });
      }
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  function move(position, action = 'position') {
    if (blocked) return;
    void send({ commandId: crypto.randomUUID(), action, expectedRevision: saved.revision, position });
  }

  function scroll(event) {
    if (blocked || operation.current || value.recovered) return;
    clearTimeout(scrollTimer.current);
    const scrollTop = Math.min(1000000, Math.max(0, Math.round(event.currentTarget.scrollTop)));
    if (scrollTop !== page.scrollTop) scrollTimer.current = setTimeout(() =>
      send({ commandId: crypto.randomUUID(), action: 'position', expectedRevision: saved.revision, position: { ...page, scrollTop } }, true), 500);
  }

  const target = selected && noticeTarget(selected);
  return <>
    {refreshError && <div className="v-notice flex flex-wrap gap-2">
      <p role="status">{t('Organization updates could not be refreshed.')}</p>
      <RetryRead error={refreshError} locale={locale} onRetry={() => refresh()} label={t('Refresh updates')} />
    </div>}
    {value.recovered && <p role="status" className="v-notice">{t('Your saved notification view changed. The current updates are shown.')}</p>}
    <ProductPanel className="v-filter-bar flex flex-wrap items-center justify-between gap-3" aria-label={copy('Notification filter')}>
      <div className="flex flex-wrap items-center gap-3">
        {['all','unread'].map(filter => <ProductAction key={filter} variant={page.filter === filter ? 'secondary' : 'quiet'}
          aria-pressed={page.filter === filter} disabled={blocked} onClick={() => move({ ...clearView, filter })}>
          {copy(filter === 'all' ? 'All' : 'Unread')}
        </ProductAction>)}
        <p className="text-sm v-muted" role="status">{copy('{count} unread', { count: value.unread })}</p>
      </div>
      <ProductAction busy={pending} disabled={blocked || !value.unread || !value.through} onClick={() =>
        send({ action: 'read-all', commandId: crypto.randomUUID(), through: value.through })}>{copy('Mark all as read')}</ProductAction>
    </ProductPanel>
    {notice && <div role={notice.failed ? 'alert' : 'status'} className={notice.failed ? 'v-notice v-error' : 'v-muted'}>
      {copy(t(notice.text))}
      {retry && <ProductAction className="ms-2" busy={pending} onClick={() => send(retry)}>{copy('Try again')}</ProductAction>}
    </div>}
    {selected && <ProductPanel ref={detail} tabIndex={-1} aria-labelledby="organization-notification-detail">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm v-muted">{t('Notification details')}</p>
          <h2 id="organization-notification-detail" className="text-lg font-medium">{t(auditActions[selected.operation])}</h2>
          {selected.subject && <p className="mt-2 break-words">{selected.subject}</p>}
          <time className="mt-2 block v-muted text-sm" dateTime={selected.createdAt}>{t('{date} UTC', { date: stamp(locale, selected.createdAt) })}</time>
        </div>
        <ProductAction disabled={blocked} onClick={() => move({ ...page, selectedId: null })}>{t('Close details')}</ProductAction>
      </div>
      {target && <ProductAction className="mt-4 inline-flex items-center gap-2" to={target.href}>{t(target.label)}
        <ArrowUpRight size={16} aria-hidden="true" /></ProductAction>}
    </ProductPanel>}
    <ProductPanel className="min-w-0" aria-label={copy('Notification inbox')}>
      <div className="max-h-[min(64vh,46rem)] overflow-y-auto overscroll-contain" ref={list} onScroll={scroll}
        role="region" tabIndex={value.items.length ? 0 : undefined} aria-label={t('Notification list')}>
        {value.items.length ? <ul className="divide-y">
          {value.items.map(row => <li key={row.id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-medium">{t(auditActions[row.operation])}</h2>
                {row.subject && <p className="v-muted mt-1 break-words">{row.subject}</p>}
              </div>
              <time className="v-muted text-sm" dateTime={row.createdAt}>{stamp(locale, row.createdAt)}</time>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <ProductAction variant="quiet" disabled={blocked || selected?.id === row.id}
                onClick={() => move({ ...page, selectedId: row.id, scrollTop: Math.round(list.current?.scrollTop || 0) }, 'open')}>
                {t(selected?.id === row.id ? 'Open notification' : 'View notification')}
              </ProductAction>
              {!row.readAt ? <ProductAction disabled={blocked} onClick={() => send({ action: 'read', commandId: crypto.randomUUID(), eventId: row.id })}>
                {copy('Mark as read')}
              </ProductAction> : <span className="v-muted text-sm">{t('Read')}</span>}
            </div>
          </li>)}
        </ul> : <p className="py-5 v-muted">{copy(page.filter === 'unread' ? 'You have no unread notifications.' : 'No notifications yet.')}</p>}
      </div>
      {(page.after || value.next) && <nav className="mt-4 flex flex-wrap gap-3" aria-label={t('Notification pages')}>
        {page.after && <ProductAction disabled={blocked} onClick={() => move({ ...clearView, filter: page.filter })}>{copy('Latest notifications')}</ProductAction>}
        {value.next && <ProductAction disabled={blocked} onClick={() => move({ ...clearView, filter: page.filter, after: value.next })}>{copy('Older notifications')}</ProductAction>}
      </nav>}
    </ProductPanel>
  </>;
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useClassroomDraft } from '@/hooks/useClassroomDraft';
import { organizationCopy } from '@/lib/organizationCopy';
import { completeSeatDraft, seatDraftValue, seatHistoryCursor, seatRequestsClient, seatRequestsKey } from '@/services/seatRequestsClient';
import ClassroomDraftStatus from '@/components/dashboard/ClassroomDraftStatus';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';
import ReadRecovery, { RetryRead } from './ReadRecovery';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import { privateRead } from '@/lib/privateRead';
const accessChanged = cause => [401, 403, 404].includes(cause?.status);
const earlierStatus = {
  pending: 'Pending on the earlier device',
  acknowledged: 'Acknowledged on the earlier device',
  cancelled: 'Cancelled on the earlier device',
};

function SeatUnavailable({ copy: t, disabled = false, error }) {
  return <ProductPanel id="plan-seats">
    <ReadRecovery error={error} blocked title={t('Seat requests are currently unavailable.')}
      detail={disabled ? undefined : t('Choose an approved workspace you own to manage seat requests.')}
      alternative={disabled ? undefined : { to: '/dashboard/workspaces', label: t('Workspaces') }} />
  </ProductPanel>;
}

export default function AccountSeatRequests({ account, active, locale }) {
  const t = (name, params) => organizationCopy(locale, name, params);
  if (!account?.account_features?.organization_seat_requests || active.isPersonal || active.role !== 'OWNER') {
    return <SeatUnavailable copy={t} disabled={!account?.account_features?.organization_seat_requests} />;
  }
  return <SeatRequests key={account.id + ':' + active.id} uid={account.id} workspaceId={active.id} copy={t} locale={locale} />;
}

function SeatRequests({ uid, workspaceId, copy: t, locale }) {
  const [params] = useSearchParams();
  const after = seatHistoryCursor(params);
  const client = useMemo(() => seatRequestsClient(uid, workspaceId, () => firebaseAuth.currentProfile()?.id), [uid, workspaceId]);
  const key = seatRequestsKey(uid, workspaceId, after);
  const query = useQuery({ queryKey: key, queryFn: privateRead(accessChanged, ({ signal }) => client.list(after, signal)),
    retry: false, retryOnMount: false });
  if (accessChanged(query.error)) return <SeatUnavailable copy={t} error={query.error} />;
  if (!query.data) return <ProductPanel id="plan-seats" aria-labelledby="seat-heading">
    <h2 id="seat-heading" className="text-lg font-medium">{t('Request seats')}</h2>
    {query.isError || query.isPaused
      ? <ReadRecovery title={t('Seat requests are currently unavailable.')} error={query.error}
        offline={query.isPaused} busy={query.isFetching} onRetry={() => query.refetch()} retryLabel={t('Refresh requests')}
        alternative={after ? { to: '/dashboard/subscription?section=seats#plan-seats', label: t('First page') } : undefined} />
      : <WorkspaceSkeleton label={t('Loading seat requests…')} rows={2} />}
  </ProductPanel>;
  return <SeatEditor {...{ uid, workspaceId, client, after, locale, params }} copy={t} value={query.data}
    uncertain={query.isError} refresh={query.refetch} failure={query.error} checking={query.isFetching} />;
}

function SeatEditor({ uid, workspaceId, client, after, locale, params, copy: t, value, uncertain, refresh, failure, checking }) {
  const cache = useQueryClient();
  const [intent, setIntent] = useState(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState(null);
  const [dialogError, setDialogError] = useState('');
  const operation = useRef(null);
  const dialog = useRef(null);
  const seatsInput = useRef(null);
  useEffect(() => () => operation.current?.abort(), []);

  // Read back using the displayed history cursor so autosave can refresh the
  // pending request and the draft without resetting the person's current page.
  const read = useCallback(async signal => {
    const current = await client.list(after, signal);
    cache.setQueryData(seatRequestsKey(uid, workspaceId, after), current);
    return current;
  }, [after, cache, client, uid, workspaceId]);
  const readDraft = useCallback(async () => (await read()).draft, [read]);
  const write = useCallback((body, commandId, expectedRevision) =>
    client.command({ action: 'draft', commandId, expectedRevision, value: body }), [client]);
  const draft = useClassroomDraft(value.draft, { write, read: readDraft, validate: seatDraftValue, followSaved: true });

  function begin(action) {
    if (operation.current) return;
    setNotice(null);
    setDialogError('');
    setIntent(action === 'submit' ? {
      action, commandId: crypto.randomUUID(), expectedRevision: draft.saved.revision, seats: draft.saved.value.seats,
    } : { action, commandId: crypto.randomUUID(), requestId: value.pending.id, seats: String(value.pending.seats) });
    dialog.current?.showModal();
  }

  async function confirm() {
    if (!intent || operation.current) return;
    const { seats: _seats, ...command } = intent;
    const controller = new AbortController();
    operation.current = controller;
    setPending(true);
    setDialogError('');
    try {
      await client.command({ ...command, confirmed: true }, controller.signal);
      await read(controller.signal);
      dialog.current?.close();
      setIntent(null);
      setNotice(intent.action === 'submit' ? 'Seat request submitted for review.' : 'Seat request withdrawn.');
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause?.status === 409 || accessChanged(cause)) {
        dialog.current?.close();
        setIntent(null);
        setNotice({ error: true, label: cause?.code === 'seat_request_pending' ?
          'This workspace already has a request pending review.' : 'Your saved request changed. Review it before trying again.' });
        const key = seatRequestsKey(uid, workspaceId, after);
        await cache.invalidateQueries({ queryKey: key });
      } else {
        setDialogError('The request could not be confirmed. Retry to check the same action.');
      }
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  function historyTo(cursor) {
    const destination = new URLSearchParams(params);
    destination.set('section', 'seats');
    if (cursor) destination.set('seatAfter', cursor);
    else destination.delete('seatAfter');
    return '/dashboard/subscription?' + destination.toString() + '#plan-seat-history';
  }
  const dateLabel = at => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(at));
  const showDraftStatus = draft.dirty || draft.saved.revision > 0 || draft.phase !== 'ready';
  const canReuse = !uncertain && !pending && ['ready', 'saved'].includes(draft.phase) && !draft.dirty &&
    !draft.value.seats && !draft.value.purpose && value.pending === null;
  function reuseEarlier(row) {
    if (!canReuse) return;
    draft.setValue({ seats: String(row.seats), purpose: row.purpose });
    seatsInput.current?.focus();
  }

  const reviewDisabled = uncertain || value.pending !== null || draft.dirty || ['saving', 'retry', 'conflict'].includes(draft.phase) ||
    !completeSeatDraft(draft.saved.value) || draft.saved.revision < 1 || pending;
  return <>
    <ProductPanel id="plan-seats" aria-labelledby="seat-heading">
      <h2 id="seat-heading" className="text-lg font-medium" tabIndex={-1}>{t('Request seats')}</h2>
      <p className="v-muted mt-3">{t('Choose the number of seats to request for {workspace}. Billing confirms active seats separately.', { workspace: value.workspaceName })}</p>
      {uncertain && <div className="v-notice v-error mt-3">
        <p role="alert">{t('Your latest seat requests could not be checked.')}</p>
        <RetryRead busy={checking} error={failure} locale={locale} onRetry={() => refresh()} label={t('Refresh requests')} />
      </div>}
      <form className="mt-4 grid max-w-xl gap-4" onSubmit={event => { event.preventDefault(); if (!reviewDisabled) begin('submit'); }}>
        <div>
          <label htmlFor="organization-seat-count" className="block text-sm font-medium">{t('Requested seats')}</label>
          <input id="organization-seat-count" ref={seatsInput} className="v-field mt-2" inputMode="numeric" maxLength={6}
            value={draft.value.seats} disabled={pending} aria-describedby="organization-seat-limit"
            onChange={event => draft.setValue({ ...draft.value, seats: event.target.value.replace(/[^0-9]/g, '').slice(0, 6) })} />
          <p className="v-muted text-sm mt-2" id="organization-seat-limit">{t('Enter a whole number from 1 to 100,000.')}</p>
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="organization-seat-purpose">{t('Purpose')}</label>
          <textarea id="organization-seat-purpose" className="v-field mt-2" rows={4} maxLength={1000} disabled={pending}
            value={draft.value.purpose} onChange={event => draft.setValue({ ...draft.value, purpose: event.target.value })} />
        </div>
        {showDraftStatus && <ClassroomDraftStatus draft={draft} copy={t} leaveLabel="Leave seat request editor?" />}
        <ProductAction type="submit" variant="primary" className="justify-self-start" disabled={reviewDisabled}>{t('Review request')}</ProductAction>
      </form>
      {notice && <p className={notice.error ? 'v-notice v-error mt-4' : 'v-muted mt-4'}
        role={notice.error ? 'alert' : 'status'}>{t(notice.label || notice)}</p>}
    </ProductPanel>

    {value.pending && <ProductPanel id="plan-pending-seats" aria-labelledby="pending-seat-title">
      <h2 id="pending-seat-title" className="text-lg font-medium" tabIndex={-1}>{t('Pending review')}</h2>
      <p className="mt-3">{t('{count} requested seats', { count: value.pending.seats })}</p>
      <p className="v-muted mt-2 whitespace-pre-wrap break-words">{value.pending.purpose}</p>
      <p className="v-muted mt-2">{t('Submitted {date} UTC', { date: dateLabel(value.pending.submittedAt) })}</p>
      <ProductAction className="mt-4" disabled={pending || uncertain} onClick={() => begin('withdraw')}>{t('Withdraw request')}</ProductAction>
    </ProductPanel>}

    <ProductPanel id="plan-seat-history" aria-labelledby="seat-history-title">
      <h2 id="seat-history-title" className="text-lg font-medium">{t('Request history')}</h2>
      {value.history.length ? <ul className="mt-4 space-y-4">
        {value.history.map(row => <li key={row.id} className="border-t pt-4">
          <p className="font-medium">{t('{count} requested seats', { count: row.seats })}{' '}
            <span className="v-muted font-normal">{t(row.status === 'earlier' ? earlierStatus[row.earlierStatus] : 'Withdrawn')}</span>
          </p>
          <p className="v-muted mt-2 whitespace-pre-wrap break-words">{row.purpose}</p>
          <p className="v-muted mt-2">{row.status === 'earlier'
            ? t('Recorded {date} UTC', { date: dateLabel(row.submittedAt) })
            : t('Withdrawn {date} UTC', { date: dateLabel(row.withdrawnAt) })}</p>
          {row.status === 'earlier' && row.earlierStatusAt && <p className="v-muted mt-2">
            {t('Status recorded {date} UTC', { date: dateLabel(row.earlierStatusAt) })}
          </p>}
          {row.status === 'earlier' && row.earlierStatus === 'pending' && canReuse && <ProductAction className="mt-3" onClick={() => reuseEarlier(row)}>
            {t('Use in a new draft')}
          </ProductAction>}
        </li>)}
      </ul> : <p className="v-muted mt-3">{t('No past seat requests.')}</p>}
      {(value.next || after) && <nav aria-label={t('Request history')} className="mt-4 flex flex-wrap gap-3">
        {after && <ProductAction to={historyTo(null)}>{t('First page')}</ProductAction>}
        {value.next && <ProductAction to={historyTo(value.next)}>{t('Older requests')}</ProductAction>}
      </nav>}
    </ProductPanel>

    <dialog ref={dialog} className="v-card v-classroom-dialog" aria-labelledby="seat-confirm-title" onCancel={event => {
      if (pending) event.preventDefault();
    }}>
      <h2 id="seat-confirm-title">{t(intent?.action === 'withdraw' ? 'Withdraw this request?' : 'Submit for billing review?')}</h2>
      {intent && <p className="v-muted mt-3">{t('{count} requested seats for {workspace}', { count: Number(intent.seats), workspace: value.workspaceName })}</p>}
      {dialogError && <p role="alert" className="v-notice v-error mt-3">{t(dialogError)}</p>}
      <div className="v-classroom-actions mt-4">
        <ProductAction onClick={() => dialog.current?.close()} disabled={pending}>{t('Keep editing')}</ProductAction>
        <ProductAction variant={intent?.action === 'withdraw' ? 'danger' : 'primary'} busy={pending} onClick={confirm}>
          {t(dialogError ? 'Retry confirmation' : intent?.action === 'withdraw' ? 'Confirm withdrawal' : 'Submit request')}
        </ProductAction>
      </div>
    </dialog>
  </>;
}

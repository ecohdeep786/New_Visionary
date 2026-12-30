import { Handshake } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';
import { dateLocale } from '@/lib/datetime';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { consentsKey, createConsentClient, forgetConsentViews } from '@/services/consentClient';

const states = { active: 'Active', pending: 'Scheduled', expired: 'Expired', revoked: 'Revoked' };
const purposes = new Map([
  ['learning_sessions', 'Learning sessions'], ['document_sharing', 'Document sharing'],
  ['downloads', 'Downloads'], ['model_context', 'AI context'], ['telemetry_optional', 'Optional analytics'],
]);
const canWithdraw = grant => grant.state === 'active' || grant.state === 'pending';

function PermissionDetails({ grant, t, dates }) {
  const time = value => <time dateTime={value} suppressHydrationWarning>{dates.format(new Date(value))}</time>;
  // Only a short reference is available here. Never print an opaque resource ID in full.
  const suffix = grant.resourceId?.match(/.{3,}([A-Za-z0-9]{6})$/)?.[1];
  return <>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h3 className="min-w-0 break-words font-medium">
        {purposes.has(grant.purpose) ? t(purposes.get(grant.purpose)) : grant.purpose}
      </h3>
      <span className="v-muted text-sm">{t(states[grant.state])}</span>
    </div>
    <p className="mt-1 break-words text-sm">
      {grant.resourceId === null ? t('Whole account') : t('One item')}{suffix && <> · <bdi>…{suffix}</bdi></>}
      {' · '}{t('Policy version {version}', { version: grant.consentVersion })}
    </p>
    <p className="v-muted mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      <span>{t('Start')} {time(grant.grantedAt)}</span>
      <span>{grant.expiresAt ? <>{t('Expiry')} {time(grant.expiresAt)}</> : t('No expiry')}</span>
      {grant.revokedAt && <span>{t('Withdrawn')} {time(grant.revokedAt)}</span>}
    </p>
  </>;
}

export default function ConnectedConsents({ accountId }) {
  const { data } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const dates = useMemo(() => new Intl.DateTimeFormat(dateLocale(locale), { dateStyle: 'medium', timeStyle: 'short' }), [locale]);
  const cache = useQueryClient();
  const restoring = useIsRestoring();
  const [cursor, setCursor] = useState(null);
  const [review, setReview] = useState(null);
  const activeReview = useRef(null);
  const selected = review?.grant;
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const lock = useRef(false);
  const client = useMemo(() => createConsentClient({
    getAccountId: () => firebaseAuth.currentProfile()?.id === accountId ? accountId : null,
  }), [accountId]);
  const query = useQuery({
    queryKey: consentsKey(accountId, cursor),
    queryFn: ({ signal }) => client.list(cursor, signal),
    retry: false, retryOnMount: false, gcTime: 0, refetchOnMount: false, refetchOnWindowFocus: 'always',
  });
  const page = query.isSuccess && !query.isPaused ? query.data : null;
  // A later focus or reconnect read can settle an interrupted withdrawal.
  const revoked = notice && page?.available && page.grants.some(row =>
    row.id === notice.grantId && row.state === 'revoked');
  const unconfirmed = notice && !revoked && !notice.received;
  const actionsDisabled = saving || restoring || query.fetchStatus !== 'idle';
  function clearReview() {
    activeReview.current = null;
    setReview(null);
  }
  function reviewGrant(grant) {
    const snapshot = cache.getQueryState(consentsKey(accountId, cursor));
    if (actionsDisabled || lock.current || snapshot?.status !== 'success' || snapshot.fetchStatus !== 'idle' ||
        !snapshot.data?.available || !snapshot.data.grants.includes(grant) || !canWithdraw(grant)) return;
    const next = { grant, snapshot };
    activeReview.current = next;
    setReview(next);
    setNotice(null);
  }
  useEffect(() => () => { activeReview.current = null; }, [accountId, cursor]);
  useEffect(() => {
    // React Query can reuse an identical grant after a new read.
    if (review && (query.fetchStatus !== 'idle' || !page?.available ||
        cache.getQueryState(consentsKey(accountId, cursor)) !== review.snapshot)) clearReview();
  }, [accountId, cache, cursor, page, query.fetchStatus, query.dataUpdatedAt, review]);

  async function revoke() {
    if (!review || activeReview.current !== review || actionsDisabled || lock.current) return;
    // A refetch can change the reviewed terms before React delivers the updated row.
    const latest = cache.getQueryState(consentsKey(accountId, cursor));
    if (latest !== review.snapshot || latest?.status !== 'success' || latest.fetchStatus !== 'idle' ||
        !latest.data?.available || !latest.data.grants.includes(selected) || !canWithdraw(selected) ||
        firebaseAuth.currentProfile()?.id !== accountId) return clearReview();
    activeReview.current = null;
    lock.current = true;
    setSaving(true);
    setNotice(null);
    try {
      // A dropped receipt can still mean the permission ended. Read once, never retry the write.
      const received = await client.revoke(selected.id).then(() => true, () => false);
      forgetConsentViews(cache, accountId, selected.purpose);
      await query.refetch({ throwOnError: true });
      setNotice({ grantId: selected.id, received });
    } catch {
      setNotice({ grantId: selected.id, received: false });
    } finally {
      lock.current = false;
      clearReview();
      setSaving(false);
    }
  }

  return <section aria-labelledby="consents-heading" className="mt-6 max-w-2xl rounded-2xl border bg-white p-6" lang={locale}>
    <h2 id="consents-heading" className="text-xl font-semibold"><Handshake aria-hidden="true" />{t('Sharing consents')}</h2>
    {page?.available && page.grants.some(canWithdraw) &&
      <p className="mt-2 v-muted">{t('Review and withdraw permissions linked to your account.')}</p>}
    {query.isPaused && <p role="status" className="mt-3">{t('Reconnect to review permissions.')}</p>}
    {!query.isPaused && query.isPending && <p role="status" className="mt-3">{t('Checking your consents…')}</p>}
    {!query.isPaused && query.isError && <p role="alert" className="mt-3">{t('Consent controls are unavailable. Try refreshing.')}</p>}
    {/* The server's available:false is an authoritative capability state, not a
        failed read: refreshing cannot change it, so it must not borrow the
        retry-advice error copy. */}
    {query.isSuccess && page?.available === false && <p role="status" className="mt-3">{t('Consent controls are not available for this account yet. Your saved account records are unaffected.')}</p>}
    {page?.available && page.grants.length === 0 && <p className="mt-3">{t('No consents on this page.')}</p>}
    {page?.available && page.grants.length > 0 && <ul className="mt-4 divide-y">
      {page.grants.map((grant, index) => <li key={grant.id} className="py-4">
        <div id={'consent-details-' + index}><PermissionDetails grant={grant} t={t} dates={dates} /></div>
        {canWithdraw(grant) && selected !== grant && <button type="button" aria-describedby={'consent-details-' + index}
          className="mt-2 min-h-11 rounded-xl border px-4" disabled={actionsDisabled}
          onClick={() => reviewGrant(grant)}>{t('Withdraw consent')}</button>}
        {canWithdraw(grant) && selected === grant && <div className="mt-3">
          <p role="status">{grant.state === 'pending' ? t('Withdraw this permission before access begins?')
            : t('Confirm withdrawal? This ends access granted through this consent.')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" aria-describedby={'consent-details-' + index} className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={revoke}>{saving ? t('Withdrawing…') : t('Confirm withdrawal')}</button>
            <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={clearReview}>{t('Keep consent')}</button>
          </div>
        </div>}
      </li>)}
    </ul>}
    <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={() => { clearReview(); setNotice(null); query.refetch(); }}>{t('Refresh consents')}</button>
      {cursor && <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={() => { clearReview(); setNotice(null); setCursor(null); }}>{t('First page')}</button>}
      {page?.nextCursor && <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={() => { clearReview(); setNotice(null); setCursor(page.nextCursor); }}>{t('Next page')}</button>}
    </div>
    {notice && <p className="mt-3" role={unconfirmed ? 'alert' : 'status'}>
      {revoked ? t('Consent revoked.') : unconfirmed
        ? t('Could not confirm the latest consent status. Refresh the list before trying again.')
        : t('Refresh to check the latest consent status.')}
    </p>}
  </section>;
}

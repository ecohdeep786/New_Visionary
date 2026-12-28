import { Handshake } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useIsRestoring, useQuery } from '@tanstack/react-query';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { consentsKey, createConsentClient } from '@/services/consentClient';

const states = { active: 'Active', pending: 'Pending', expired: 'Expired', revoked: 'Revoked' };

export default function ConnectedConsents({ accountId }) {
  const { data } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const state = key => t(states[key]);
  const restoring = useIsRestoring();
  const [cursor, setCursor] = useState(null);
  const [selected, setSelected] = useState(null);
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
  const page = query.isSuccess ? query.data : null;
  const actionsDisabled = saving || restoring;

  async function revoke() {
    if (restoring || lock.current || !page?.grants.some(row => row.id === selected && row.state === 'active')) return;
    lock.current = true;
    setSaving(true);
    setNotice(null);
    try {
      await client.revoke(selected);
      setSelected(null);
      const latest = await query.refetch({ throwOnError: true });
      const revoked = latest.data?.grants.some(row => row.id === selected && row.state === 'revoked');
      setNotice({ text: revoked ? t('Consent revoked.') : t('Refresh to check the latest consent status.') });
    } catch {
      await query.refetch();
      setNotice({ error: true, text: t('Could not confirm the latest consent status. Refresh the list before trying again.') });
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return <section aria-labelledby="consents-heading" className="mt-6 max-w-2xl rounded-2xl border bg-white p-6" lang={locale}>
    <h2 id="consents-heading" className="text-xl font-semibold"><Handshake aria-hidden="true" />{t('Sharing consents')}</h2>
    <p className="mt-2 v-muted">{t('Review and withdraw permissions linked to your account.')}</p>
    {query.isPending && <p role="status" className="mt-3">{t('Checking your consents…')}</p>}
    {query.isError && <p role="alert" className="mt-3">{t('Consent controls are unavailable. Try refreshing.')}</p>}
    {/* The server's available:false is an authoritative capability state, not a
        failed read: refreshing cannot change it, so it must not borrow the
        retry-advice error copy. */}
    {query.isSuccess && page?.available === false && <p role="status" className="mt-3">{t('Consent controls are not available for this account yet. Your saved account records are unaffected.')}</p>}
    {page?.available && page.grants.length === 0 && <p className="mt-3">{t('No consents on this page.')}</p>}
    {page?.available && page.grants.length > 0 && <ul className="mt-4 divide-y">
      {page.grants.map(grant => <li key={grant.id} className="py-3">
        <p className="break-words">{grant.purpose} · {state(grant.state)}</p>
        {grant.state === 'active' && selected !== grant.id && <button type="button" className="mt-2 min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={() => { setSelected(grant.id); setNotice(null); }}>{t('Withdraw consent')}</button>}
        {grant.state === 'active' && selected === grant.id && <div className="mt-2">
          <p>{t('Confirm withdrawal? This ends access granted through this consent.')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={revoke}>{saving ? t('Withdrawing…') : t('Confirm withdrawal')}</button>
            <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={() => setSelected(null)}>{t('Keep consent')}</button>
          </div>
        </div>}
      </li>)}
    </ul>}
    <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled || query.isFetching} onClick={() => { setNotice(null); query.refetch(); }}>{t('Refresh consents')}</button>
      {cursor && <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={() => { setSelected(null); setNotice(null); setCursor(null); }}>{t('First page')}</button>}
      {page?.nextCursor && <button type="button" className="min-h-11 rounded-xl border px-4" disabled={actionsDisabled} onClick={() => { setSelected(null); setNotice(null); setCursor(page.nextCursor); }}>{t('Next page')}</button>}
    </div>
    {notice && <p className="mt-3" role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </section>;
}

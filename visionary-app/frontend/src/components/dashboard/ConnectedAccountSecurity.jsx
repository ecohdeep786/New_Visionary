import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/AuthContext';
import { listAccountDevices } from '@/services/accountDevices';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { recoveryText } from '@/lib/readRecovery';
import { WorkspaceSkeleton } from '@/components/ui/WorkspaceFeedback';
import ReadRecovery from './ReadRecovery';

const statusLabels = { active: 'Active', expired: 'Expired', revoked: 'Signed out', unknown: 'Status unknown' };
const endedSession = item => !item.current && (item.status === 'expired' || item.status === 'revoked');

export default function ConnectedAccountSecurity({ embedded = false }) {
  const { account, logout } = useAuth();
  const accountId = account.id;
  const { data } = useConnectedWorkspace();
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = connectedSurfaceCopy(locale);
  const status = key => t(statusLabels[key]);
  const canSignOutAll = account.auth_features?.global_sign_out === true;
  const [cursor, setCursor] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [commandError, setCommandError] = useState('');
  const inFlight = useRef(false);
  const revokeButton = useRef(null);
  const confirmButton = useRef(null);
  const query = useQuery({
    queryKey: ['account', accountId, 'devices', cursor],
    queryFn: () => listAccountDevices(accountId, cursor),
    refetchOnWindowFocus: current => current.state.error ? false : 'always',
    refetchOnReconnect: current => current.state.error?.retryAt > Date.now() ? false : 'always',
    retry: false,
    retryOnMount: false,
    gcTime: 0,
  });

  async function revokeSessions() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setCommandError('');
    try {
      await logout({ allDevices: true });
    } catch {
      setCommandError('Could not confirm sign-out on all devices. Check your connection and try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const Heading = embedded ? 'h2' : 'h1';
  const Subheading = embedded ? 'h3' : 'h2';
  const anchorProps = embedded ? { id: 'settings-security', tabIndex: -1 } : {};
  const sessions = query.isSuccess ? query.data.items : [];
  // Keep the current browser and every session with unconfirmed status visible.
  const recent = sessions.filter(item => !endedSession(item));
  const ended = sessions.filter(endedSession);
  const sessionList = items => <ul className={embedded ? 'settings-session-list' : 'mt-3 divide-y'}>
    {items.map(item => <li className={embedded ? 'settings-session-row' : 'py-3'} key={item.id}>
      <p className="settings-session-name">{item.current ? t('This browser') : `${t('Browser session')} · ${String(item.id).slice(-4).toUpperCase()}`} · {status(item.status)}</p>
      {item.lastSeenAt && <p className="mt-1 text-sm v-muted">{t('Last active')} <time dateTime={item.lastSeenAt}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.lastSeenAt))}</time></p>}
    </li>)}
  </ul>;
  return <section className={embedded ? 'settings-group settings-security' : 'max-w-2xl rounded-2xl border bg-white p-6'} lang={locale} {...anchorProps}>
    <Heading className={embedded ? 'settings-section-title' : 'text-2xl font-semibold'}>{t(embedded ? 'Browser sessions' : 'Account security')}</Heading>
    {!embedded && <Subheading className="mt-6 text-lg font-semibold">{t('Browser sessions')}</Subheading>}
    {query.isError || query.isPaused ? <ReadRecovery title={recoveryText(locale, 'sessions')} headingLevel={embedded ? 3 : 2}
      error={query.error} offline={query.isPaused} busy={query.isFetching} onRetry={() => query.refetch()}
      retryLabel={t('Refresh sessions')} alternative={{ to: '/contact', label: recoveryText(locale, 'support') }} />
      : query.isPending ? <WorkspaceSkeleton label={t('Checking account sessions…')} rows={2} />
        : <>
          <button className="v-button settings-refresh mt-3" type="button" disabled={query.isFetching} onClick={() => query.refetch()}>{t('Refresh sessions')}</button>
          {query.isFetching && <p className="mt-3" role="status">{t('Checking account sessions…')}</p>}
        </>}
    {query.isSuccess && <>
      {query.data.items.length === 0 && <p className="mt-4">{t('No sessions on this page.')}</p>}
      {recent.length > 0 && sessionList(recent)}
      {ended.length > 0 && <details key={cursor} className="settings-session-history">
        <summary>{t('Previous sessions')} ({ended.length.toLocaleString(locale)})</summary>
        {sessionList(ended)}
      </details>}
    </>}
    <div className="settings-pagination">
      {cursor && <button className="v-button" type="button" onClick={() => setCursor(null)}>{t('First page')}</button>}
      {query.isSuccess && query.data.nextCursor && <button className="v-button" type="button" onClick={() => setCursor(query.data.nextCursor)}>{t('Next page')}</button>}
    </div>
    {canSignOutAll && <div className="settings-sign-out">
      <button ref={revokeButton} className="v-button" type="button" aria-expanded={confirming}
        disabled={busy} onClick={() => {
          setConfirming(value => !value);
          setCommandError('');
          if (!confirming) requestAnimationFrame(() => confirmButton.current?.focus());
        }}>{t('Sign out on all devices')}</button>
      {confirming && <div className="settings-confirmation" role="group" aria-label={t('Sign out on all devices')}>
        <p>{t('This ends your other sessions and signs you out of this browser.')}</p>
        <div className="settings-confirmation-actions">
          <button ref={confirmButton} className="v-button primary" type="button" disabled={busy} onClick={revokeSessions}>{busy ? t('Signing out…') : t('Confirm sign-out')}</button>
          <button className="v-button" type="button" disabled={busy} onClick={() => { setConfirming(false); setCommandError(''); revokeButton.current?.focus(); }}>{t('Cancel')}</button>
        </div>
        {commandError && <p className="mt-3" role="alert">{commandError}</p>}
      </div>}
    </div>}
  </section>;
}

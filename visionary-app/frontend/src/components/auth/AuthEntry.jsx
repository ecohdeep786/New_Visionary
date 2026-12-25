import { useRef, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import AuthLayout from '@/components/AuthLayout';
import RequestReference from '@/components/ui/RequestReference';
import { useHydrated } from '@/hooks/useHydrated';
import { useRetryDelay } from '@/hooks/useRetryDelay';
import { useAuth } from '@/lib/AuthContext';
import { authDestination } from '@/lib/authReturnTo';
import { recoveryText } from '@/lib/readRecovery';
import { sessionLanguage, sessionMessage, sessionText } from '@/lib/sessionRecovery';
import { Spinner, primaryBtnClass } from './AuthUI';
import './session-recovery.css';

const subscribe = notify => onlineManager.subscribe(notify);
const online = () => onlineManager.isOnline() && navigator.onLine !== false;
const serverOnline = () => true;

export function SessionRetry({ error, check, protectedPage = false }) {
  const location = useLocation();
  const hydrated = useHydrated();
  const locale = hydrated ? sessionLanguage(navigator.languages || [navigator.language]) : 'en';
  const connected = useSyncExternalStore(subscribe, online, serverOnline);
  const { seconds, waiting } = useRetryDelay(error.failure?.retryAt);
  const [busy, setBusy] = useState(false);
  const [retried, setRetried] = useState(false);
  const pending = useRef(false);
  const { title, detail } = sessionMessage(locale, location, error.failure, { offline: !connected, retried });
  const checking = sessionText(locale, 'checking');
  const label = seconds ? recoveryText(locale, 'countdown', seconds)
    : protectedPage ? sessionText(locale, 'retryAccount') : recoveryText(locale, 'retry');

  async function retry() {
    if (pending.current || waiting || !connected) return;
    pending.current = true;
    setBusy(true);
    try {
      // The provider owns the account transition. A failed read leaves the
      // location intact. Never retry credentials or exchange a provider token.
      await check({ quiet: true });
    } finally {
      pending.current = false;
      setRetried(true);
      setBusy(false);
    }
  }

  return <AuthLayout title={title} supportingText={detail} symbol="retry" locale={locale} step="session">
    <div className="identity-stack identity-session">
      <button className={primaryBtnClass + ' identity-primary'} type="button" onClick={retry}
        aria-disabled={busy || waiting || !connected} aria-busy={busy}>
        {busy && <Spinner />}{busy ? checking : label}
      </button>
      <span className="sr-only" role="status" aria-atomic="true">{busy ? checking : retried ? title : ''}</span>
      <RequestReference id={error.requestId} locale={locale} />
      {protectedPage && <Link to="/contact" className="identity-link">{recoveryText(locale, 'support')}</Link>}
    </div>
  </AuthLayout>;
}

// Only mount identity forms when the server says there is no signed-in
// account. This also checks available phone sign-in methods again on recovery.
export default function AuthEntry({ children }) {
  const { user, isAuthenticated, isLoadingAuth, authError, checkUserAuth } = useAuth();
  if (isLoadingAuth) return <div data-font-surface="product" role="status" aria-label="Loading your account" className="min-h-screen grid place-items-center"><Spinner /></div>;
  if (isAuthenticated) return <Navigate to={authDestination(user)} replace />;
  if (authError) return <SessionRetry error={authError} check={checkUserAuth} />;
  return children;
}

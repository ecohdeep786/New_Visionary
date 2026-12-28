import { useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { onlineManager } from '@tanstack/react-query';
import { Clock3, LockKeyhole, WifiOff } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { useWorkspace } from '@/hooks/useWorkspace';
import { useRetryDelay } from '@/hooks/useRetryDelay';
import { workspaceText } from '@/lib/workspaceStrings';
import { readState, recoveryText } from '@/lib/readRecovery';
import { StateMessage } from '@/components/ui/WorkspaceFeedback';
import ProductAction from '@/components/ui/ProductAction';
import RequestReference from '@/components/ui/RequestReference';

const subscribe = notify => onlineManager.subscribe(notify);
const online = () => onlineManager.isOnline();
const serverOnline = () => true;

export function RetryRead({ locale, error, busy, onRetry, label, ...props }) {
  const { waiting, seconds } = useRetryDelay(error?.retryAt);
  return <ProductAction {...props} busy={busy} disabled={waiting || props.disabled} onClick={onRetry}>
    {seconds ? recoveryText(locale, 'countdown', seconds) : label || recoveryText(locale, 'retry')}
  </ProductAction>;
}

// Only retry reads here. Editors keep their own drafts, version checks and
// idempotency keys for explicitly retried writes.
export default function ReadRecovery({
  error, blocked, offline, title, detail, item = false, busy, onRetry, retryLabel,
  alternative, icon, headingLevel, className, workspaceSetup = false,
}) {
  const { data } = useWorkspace();
  const { checkUserAuth } = useAuth();
  const { pathname } = useLocation();
  const connected = useSyncExternalStore(subscribe, online, serverOnline);
  const [checking, setChecking] = useState(false);
  const locale = data?.preferences?.interfaceLocale || 'en';
  const t = key => recoveryText(locale, key);
  const state = readState(error, { offline: offline || !connected, blocked, workspaceSetup });
  const expired = state === 'expired';
  const retryable = Boolean(onRetry) && state !== 'blocked' && state !== 'offline';
  const destination = alternative ?? (pathname === '/dashboard/home' || !onRetry || state === 'blocked'
    ? { to: '/contact', label: t('support') }
    : { to: '/dashboard/home', label: workspaceText(locale, 'home') });
  const override = {
    offline: [t('offline'), t('reconnect'), WifiOff],
    'rate-limited': [t('limited'), t('pause'), Clock3],
    expired: [t('expired'), t('session'), LockKeyhole],
  }[state];
  const suggestion = destination.to === '/dashboard/ask' ? 'classroomAlternative'
    : destination.to === '/dashboard/learn' ? 'learnAlternative' : 'blocked';
  const cause = state === 'blocked' ? t(item ? 'missing' : suggestion) : t(error?.status ? 'temporary' : 'error');
  const reauthenticate = async () => {
    setChecking(true);
    try {
      if (await checkUserAuth({ quiet: true })) await onRetry?.();
    } finally { setChecking(false); }
  };
  return <StateMessage tone={expired ? 'blocked' : state} className={className} headingLevel={headingLevel}
    icon={override?.[2] ?? icon ?? (state === 'blocked' ? LockKeyhole : undefined)}
    title={override?.[0] ?? title ?? t('records')} detail={override?.[1] ?? detail ?? cause}
    supplement={<RequestReference id={error?.requestId} locale={locale} />}>
    {(retryable || expired) && <RetryRead variant="primary" locale={locale} error={error} busy={busy || checking}
      label={expired ? t('signIn') : retryLabel} onRetry={expired ? reauthenticate : onRetry} />}
    <ProductAction variant={retryable || expired ? 'quiet' : 'primary'} to={destination.to} onClick={destination.onClick}>
      {destination.label}
    </ProductAction>
  </StateMessage>;
}

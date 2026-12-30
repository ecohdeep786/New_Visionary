import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import VisionaryLogo from '@/components/VisionaryLogo';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';

const SessionRetry = lazy(() => import('@/components/auth/AuthEntry').then(module => ({ default: module.SessionRetry })));

const DefaultFallback = () => {
  const lang = typeof document === 'undefined' ? 'en' : document.documentElement.lang;
  const message = {hi: 'Visionary से जुड़ रहे हैं…', bn: 'Visionary-র সঙ্গে সংযোগ হচ্ছে…'}[lang] || 'Connecting to Visionary…';
  return (
    <main data-launch="" data-font-surface="product" aria-busy="true">
      <VisionaryLogo className="launch-brand" />
      <p role="status">{message}</p>
    </main>
  );
};

export default function ProtectedRoute({ fallback = <DefaultFallback /> }) {
  const { isAuthenticated, isLoadingAuth, authChecked, authError, checkUserAuth } = useAuth();
  const location = useLocation();

  useEffect(() => {
    if (!authChecked && !isLoadingAuth) {
      checkUserAuth();
    }
  }, [authChecked, isLoadingAuth, checkUserAuth]);

  if (isLoadingAuth || !authChecked) {
    return fallback;
  }

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    }
    return <Suspense fallback={fallback}>
      <SessionRetry error={authError} check={checkUserAuth} protectedPage />
    </Suspense>;
  }

  if (!isAuthenticated) {
    /* Deep-link recovery (F-01): the requested destination must survive the
     * auth gate. Redirecting to /login?returnTo=… routes the post-sign-in
     * navigation through authReturnTo's hardened safeReturnTo() validation
     * (same-origin, dashboard-only, app-param stripping) instead of losing
     * the intended workspace path to the /dashboard/home fallback. */
    const intended = location.pathname + location.search;
    return <Navigate to={`/login?returnTo=${encodeURIComponent(intended)}`} replace />;
  }

  return <Outlet />;
}

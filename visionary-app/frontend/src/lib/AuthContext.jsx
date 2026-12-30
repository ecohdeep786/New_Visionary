import React, { startTransition, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { openSessionChannel } from '@/api/firebase/sessionSignal';
import { AuthContext } from './auth-context.js';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { retireHeartbeat } from '@/api/firebase/heartbeat';
import { resetQueryCache } from '@/lib/query-client';
import { authErrorMessage, authFlowError } from '@/lib/authErrors';
import { readFailure } from '@/lib/readRecovery';
export const AuthProvider = ({ children, initialSession }) => {
  const [user, setUser] = useState(initialSession?.account ?? null);
  // Server-restored accounts need never initialize the Firebase client.
  useEffect(() => {
    if (user?.id) void retireHeartbeat(import.meta.env.VITE_FIREBASE_APP_ID?.trim());
  }, [user?.id]);
  const [isLoadingAuth, setIsLoadingAuth] = useState(!initialSession);
  const [authError, setAuthError] = useState(initialSession?.unavailable
    ? { type: 'unavailable', message: 'Your account could not be loaded. Please retry.', failure: initialSession.failure, requestId: initialSession.requestId } : null);
  const requestVersion = useRef(0);
  const accountId = useRef(initialSession?.account?.id ?? null);
  const accountEpoch = useRef(0), activeCommands = useRef(0), verifiedAt = useRef(0);

  const checkUserAuth = useCallback(async (options = {}) => {
    if (options.background && activeCommands.current) return null;
    const version = ++requestVersion.current;
    if (!options.quiet) setIsLoadingAuth(true);
    try {
      const currentUser = await firebaseAuth.me({ passive: options.passive === true });
      if (version !== requestVersion.current) return null;
      if (accountId.current !== currentUser.id) { await resetQueryCache(); }
      if (version !== requestVersion.current) return null;
      const sameAccount = accountId.current === currentUser.id;
      if (!sameAccount) ++accountEpoch.current;
      accountId.current = currentUser.id;
      if (!options.passive) verifiedAt.current = Date.now();
      const showProfile = () => { setUser(currentUser); setAuthError(null); };
      // The first click or key can also start a background refresh while the
      // server-rendered route is hydrating. Keep account switches and loss of
      // access immediate, and let the current screen finish before refreshing it.
      if (sameAccount && (options.passive || options.background)) startTransition(showProfile);
      else showProfile();
      return currentUser;
    } catch (error) {
      if (version !== requestVersion.current) return null;
      // A background outage is not evidence that the authenticated account ended.
      if (options.passive && error.status !== 401 && accountId.current) return null;
      await resetQueryCache();
      if (version !== requestVersion.current) return null;
      setUser(null);
      ++accountEpoch.current;
      accountId.current = null;
      setAuthError(error.status === 401 || (!error.status && error.message === 'Not signed in') ? null : {
        type: 'unavailable', message: authErrorMessage(error, 'Your account could not be loaded. Please retry.'), failure: readFailure(error), requestId: error.requestId,
      });
      return null;
    } finally {
      if (version === requestVersion.current) setIsLoadingAuth(false);
    }
  }, []);

  const runAccountCommand = useCallback(async (action, signingIn = false) => {
    if (signingIn) { ++accountEpoch.current; ++requestVersion.current; }
    const epoch = accountEpoch.current, expectedId = signingIn ? null : accountId.current;
    if (!signingIn && !expectedId) throw authFlowError('auth/account-changed');
    ++activeCommands.current;
    try {
      const profile = await action();
      if (epoch !== accountEpoch.current || expectedId && profile?.id !== expectedId) throw authFlowError('auth/account-changed');
      if (!profile || typeof profile.id !== 'string' || typeof profile.onboarding_complete !== 'boolean' || firebaseAuth.currentProfile() !== profile) throw authFlowError('auth/profile-unavailable');
      // The authenticated mutation response is the authoritative transaction result.
      // Invalidate older reads rather than making a second network request to confirm it.
      ++requestVersion.current;
      if (accountId.current !== profile.id) { await resetQueryCache(); }
      if (epoch !== accountEpoch.current) throw authFlowError('auth/account-changed');
      accountId.current = profile.id; verifiedAt.current = Date.now();
      setUser(profile); setAuthError(null); setIsLoadingAuth(false); return profile;
    } finally { --activeCommands.current; }
  }, []);

  useEffect(() => {
    checkUserAuth({ quiet: Boolean(initialSession), passive: Boolean(initialSession) });
    const sessionChannel = openSessionChannel();
    sessionChannel?.addEventListener('message', event => {
      if (event.data !== 'changed') return;
      ++accountEpoch.current;
      void resetQueryCache();
      void checkUserAuth({ passive: true });
    });
    let observing = false;
    const refresh = async (passive = true) => {
      if (observing || document.hidden) return;
      observing = true;
      try { await checkUserAuth({ quiet: true, background: true, passive }); }
      finally { observing = false; }
    };
    const observe = () => { if (accountId.current || !sessionChannel) refresh(true); };
    const timer = window.setInterval(observe, 30000);
    const activity = event => {
      // Activity can extend a session only while online. An offline first tap must
      // not clear the verified profile or consume the next online refresh.
      if (event.isTrusted && accountId.current && !document.hidden && navigator.onLine !== false && Date.now() - verifiedAt.current >= 5 * 60 * 1000) {
        verifiedAt.current = Date.now(); refresh(false);
      }
    };
    window.addEventListener('focus', observe);
    document.addEventListener('visibilitychange', observe);
    window.addEventListener('pointerdown', activity, { passive: true, capture: true }); window.addEventListener('keydown', activity, { capture: true });
    return () => { ++requestVersion.current; window.clearInterval(timer); sessionChannel?.close(); window.removeEventListener('focus', observe); document.removeEventListener('visibilitychange', observe); window.removeEventListener('pointerdown', activity, true); window.removeEventListener('keydown', activity, true); };
  }, [checkUserAuth]);

  const logout = useCallback(async (options) => {
    ++accountEpoch.current;
    ++requestVersion.current;
    await firebaseAuth.logout(options);
    ++requestVersion.current;
    void resetQueryCache();
    accountId.current = null; setIsLoadingAuth(false); setAuthError(null);
    setUser(null);
  }, []);

  const navigateToLogin = useCallback(() => {
    window.location.href = '/login';
  }, []);

  const updateUser = useCallback(async (updates,options) => {
    return runAccountCommand(() => firebaseAuth.updateMe(updates,options));
  }, [runAccountCommand]);

  return (
    <AuthContext.Provider value={{
      user,
      account: user,
      serverSession: user && accountEpoch.current === 0 && user.id === initialSession?.account?.id ? initialSession : null,
      isAuthenticated: Boolean(user),
      isLoadingAuth,
      isLoadingPublicSettings: false,
      authError,
      appPublicSettings: null,
      authChecked: !isLoadingAuth,
      logout,
      navigateToLogin,
      checkUserAuth,
      checkAppState: checkUserAuth,
      updateUser,
      signInViaEmailPassword: (email, password) => runAccountCommand(() => firebaseAuth.loginViaEmailPassword(email, password), true),
      signInWithProvider: provider => runAccountCommand(() => firebaseAuth.loginWithProvider(provider, '/'), true),
      confirmPhoneSignIn: (confirmation, code) => runAccountCommand(() => firebaseAuth.confirmPhoneSignIn(confirmation, code), true),
      verifyEmail: email => runAccountCommand(() => firebaseAuth.verifyEmail(email), true),
      completeOnboarding: data => runAccountCommand(() => firebaseAuth.completeOnboarding(data)),
      completeIntroduction: () => runAccountCommand(() => firebaseAuth.completeIntroduction()),
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};

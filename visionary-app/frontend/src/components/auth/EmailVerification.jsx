import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { authErrorMessage } from '@/lib/authErrors';
import { authLink } from '@/lib/authReturnTo';
import { primaryBtnAutoClass, Spinner } from './AuthUI';
import { useAuth } from '@/lib/AuthContext';

export default function EmailVerification({ email, onVerified, onRestart = undefined, initialMessage = '', initialCooldown = 0 }) {
  const { verifyEmail } = useAuth();
  const location = useLocation();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(initialMessage), [cooldown, setCooldown] = useState(initialCooldown);
  useEffect(() => { if (!cooldown) return; const timer = setTimeout(() => setCooldown(value => Math.max(0, value - 1)), 1000); return () => clearTimeout(timer); }, [cooldown]);
  const act = async verify => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setMessage('');
    try {
      if (verify) { const profile = await verifyEmail(); await onVerified(profile); }
      else { await firebaseAuth.resendVerification(); setCooldown(60); setMessage('Verification link sent. Check your inbox and spam folder.'); }
    } catch (error) { if (error.code === 'auth/verification-cooldown') setCooldown(60); setMessage(authErrorMessage(error)); }
    finally { pending.current = false; setBusy(false); }
  };
  return <div className="identity-stack" aria-busy={busy}>
    <p className="identity-note">Open the verification link in your inbox, then return to this page. Check your spam folder if the email hasn’t arrived. If you reopened this page after verifying, sign in again.</p>
    {message && <p role="status" className="text-sm">{message}</p>}
    <button className={primaryBtnAutoClass + " identity-primary"} disabled={busy} onClick={() => act(true)}>{busy && <Spinner />}I verified my email</button>
    <button className="identity-link" disabled={busy || cooldown > 0} onClick={() => act(false)}>{cooldown ? 'Resend available in ' + cooldown + 's' : 'Resend verification link'}</button>
    {onRestart ? <button type="button" disabled={busy} onClick={onRestart} className="identity-link">Sign in again</button>
      : <Link to={authLink("/login", location)} state={{ email }} className="identity-link">Sign in again</Link>}
  </div>;
}

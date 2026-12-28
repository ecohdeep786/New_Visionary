import React, { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { firebaseAuth } from '@/api/firebase/authAdapter';
import AuthLayout from "@/components/AuthLayout";
import { primaryBtnClass, Spinner, InputField } from "@/components/auth/AuthUI";
import { authErrorMessage } from '@/lib/authErrors';
import { authLink } from '@/lib/authReturnTo';

/**
 * ForgotPassword — Firebase is the only identity source (FAP-93). There is no
 * local reset token to fabricate: the request goes to the connected transport
 * and the success step keeps its anti-enumeration "Check your email" view —
 * no "reset link created" claim, no token continuation link. /reset-password
 * still accepts the historical ?token param (FAP-85 regression guard).
 */
export default function ForgotPassword() {
  const location = useLocation(), pending = useRef(false);
  const [email, setEmail] = useState(typeof location.state?.email === 'string' ? location.state.email.slice(0, 320) : "");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    setError('');
    try {
      await firebaseAuth.resetPasswordRequest(email);
      setSent(true);
    } catch (cause) {
      if (cause.code === 'auth/user-not-found') setSent(true);
      else setError(authErrorMessage(cause, 'The reset request could not be sent. Please try again.'));
    } finally {
      pending.current = false;
      setLoading(false);
    }
  };

  return <AuthLayout symbol={sent ? "mail" : "key"} title={sent ? "Check your email" : "Reset your password"}
    supportingText={sent ? null : "Enter your account email to request a password reset link."}>
    {sent ? <div className="identity-stack">
      <p role="status" className="identity-note">If an account exists for <strong><bdi>{email}</bdi></strong>, you’ll receive a reset link. Check your spam folder if it doesn’t arrive.</p>
      <Link to={authLink("/login", location)} state={{ email }} className={primaryBtnClass + " identity-primary"}>Back to sign in</Link>
      <button type="button" className="identity-link" onClick={() => { setSent(false); setError(""); }}>Use a different email</button>
    </div> : <form onSubmit={handleSubmit} className="identity-form">
      <InputField label="Email address" type="email" autoComplete="email" value={email}
        onChange={event => { setEmail(event.target.value); setError(""); }} autoFocus required disabled={loading} describedBy={error ? "request-error" : undefined} />
      {error && <p id="request-error" role="alert" className="identity-error">{error}</p>}
      <button type="submit" disabled={loading} className={primaryBtnClass + " identity-primary"}>{loading && <Spinner />}{loading ? "Requesting link…" : "Send reset link"}</button>
      <Link to={authLink("/login", location)} state={{ email }} className="identity-link">Back to sign in</Link>
    </form>}
  </AuthLayout>;
}

import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { useAuth } from "@/lib/AuthContext";
import { authErrorMessage, invalidEmailAction } from "@/lib/authErrors";
import { emailActionDestination, emailActionLink } from "@/lib/authReturnTo";
import AuthLayout from "@/components/AuthLayout";
import { primaryBtnClass, Spinner, InputField, GooglePasswordField } from "@/components/auth/AuthUI";

const titles = { checking: "Checking your reset link", ready: "Set a new password", invalid: "Request a new reset link",
  unavailable: "Try your reset link again", success: "Password updated", "sign-out": "Finish signing out" };

function PasswordReset({ code, destination }) {
  const { checkUserAuth, logout } = useAuth();
  const lock = useRef(false);
  const confirmation = useRef(null);
  const firstPassword = useRef(null);
  const [state, setState] = useState(code ? "checking" : "invalid");
  const [attempt, setAttempt] = useState(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState(""), [confirm, setConfirm] = useState("");
  const [error, setError] = useState(""), [invalidField, setInvalidField] = useState("");
  const [busy, setBusy] = useState(false);
  const [requirements, setRequirements] = useState(["Use at least 6 characters."]);
  useEffect(() => {
    if (!code) return;
    let active = true;
    setState("checking");
    firebaseAuth.verifyResetLink(code).then(address => { if (active) { setEmail(address); setState("ready"); } })
      .catch(cause => { if (active) setState(invalidEmailAction(cause) ? "invalid" : "unavailable"); });
    return () => { active = false; };
  }, [code, attempt]);

  async function submit(event) {
    event.preventDefault();
    if (lock.current || state !== "ready") return;
    setError("");
    setInvalidField("");
    if (password.length < 6) { setInvalidField("password"); setError("Use at least 6 characters for your password."); firstPassword.current?.focus(); return; }
    if (password !== confirm) { setInvalidField("confirm"); setError("Passwords don’t match. Enter the same password in both fields."); confirmation.current?.focus(); return; }
    lock.current = true;
    setBusy(true);
    try {
      await firebaseAuth.resetPassword({ resetToken: code, newPassword: password });
      setPassword(""); setConfirm(""); setState("success");
      await checkUserAuth({ quiet: true });
    } catch (cause) {
      if (cause.resetCompleted) { setPassword(""); setConfirm(""); setState("sign-out"); }
      else if (invalidEmailAction(cause)) { setState("invalid"); setPassword(""); setConfirm(""); }
      else {
        if (Array.isArray(cause.requirements)) { setRequirements(cause.requirements); setInvalidField("password"); }
        setError(authErrorMessage(cause, "Your password could not be reset. Please try again."));
      }
    } finally { lock.current = false; setBusy(false); }
  }
  async function finishSignOut() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await logout(); setState("success"); }
    catch (cause) { setError(authErrorMessage(cause)); }
    finally { lock.current = false; setBusy(false); }
  }
  const login = emailActionLink("/login", destination);
  const symbol = state === "success" ? "done" : ["invalid", "unavailable"].includes(state) ? "retry" : undefined;
  function editPassword(setValue, value) {
    setValue(value);
    setError("");
    setInvalidField("");
  }
  return <AuthLayout symbol={symbol} title={titles[state]} accountInfo={state === "ready" ? email : null}>
    <div className="identity-stack">
      {state === "checking" && <p role="status" className="identity-note flex items-center gap-2"><Spinner /> Checking the link from your email…</p>}
      {state === "invalid" && <><p className="identity-note">This link is missing, expired or already used. Request a new email to reset your password.</p>
        <Link to={emailActionLink("/forgot-password", destination)} state={{ email }} className={primaryBtnClass + " identity-primary"}>Request new link</Link></>}
      {state === "unavailable" && <><p role="alert" className="identity-error">We couldn’t check this link. Check your connection and try again.</p>
        <button type="button" className={primaryBtnClass + " identity-primary"} onClick={() => setAttempt(value => value + 1)}>Try again</button></>}
      {state === "ready" && <form onSubmit={submit} className="identity-form">
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        <GooglePasswordField inputRef={firstPassword} label="New password" autoComplete="new-password" value={password} onChange={event => editPassword(setPassword, event.target.value)}
          disabled={busy} invalid={invalidField === "password"} describedBy={invalidField === "password" ? "reset-requirements reset-error" : "reset-requirements"} required autoFocus>
          <ul id="reset-requirements" className="identity-hint">{requirements.map(item => <li key={item}>{item}</li>)}</ul>
        </GooglePasswordField>
        <InputField label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" value={confirm} onChange={event => editPassword(setConfirm, event.target.value)}
          inputRef={confirmation} invalid={invalidField === "confirm"} describedBy={invalidField === "confirm" ? "reset-error" : undefined} disabled={busy} required />
        {error && <p role="alert" id="reset-error" className="identity-error">{error}</p>}
        <button type="submit" disabled={busy} className={primaryBtnClass + " identity-primary"}>{busy && <Spinner />}{busy ? "Updating password…" : "Reset password"}</button>
      </form>}
      {state === "success" && <><p role="status" className="identity-note">Sign in with your new password. Your classes and saved work stay with your account.</p>
        <Link to={login} state={{ email }} className={primaryBtnClass + " identity-primary"}>Sign in</Link></>}
      {state === "sign-out" && <><p role="status">Your password has been updated. Finish signing out of this browser before you continue.</p>
        {error && <p role="alert" className="identity-error">{error}</p>}
        <button type="button" disabled={busy} onClick={finishSignOut} className={primaryBtnClass + " identity-primary"}>Finish signing out</button></>}
      {!["success", "sign-out", "checking"].includes(state) && <Link to={login} state={{ email }} className="identity-link">Back to sign in</Link>}
    </div>
  </AuthLayout>;
}

export default function ResetPassword() {
  const [search] = useSearchParams();
  const code = search.get('oobCode') || search.get('token');
  return <PasswordReset key={code || "missing"} code={code} destination={emailActionDestination()} />;
}

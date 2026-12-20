import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useLocation } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { AuthMethods } from "@/components/SocialAuthButtons";
import BillingAuthNotice from "@/components/auth/BillingAuthNotice";
import EmailVerification from "@/components/auth/EmailVerification";
import PhoneAuth from "@/components/auth/PhoneAuth";
import { AccountAddress, BackButton, GooglePasswordField, InputField, Spinner, primaryBtnClass } from "@/components/auth/AuthUI";
import { authDestination, authLink } from "@/lib/authReturnTo";
import { CircleAlert } from "lucide-react";
import ClassBooks from "@/components/ui/ClassBooks";
import { authErrorMessage, isCredentialError } from "@/lib/authErrors";
import { useAuth } from "@/lib/AuthContext";
import useIdentityEntry from "@/hooks/useIdentityEntry";
import useSignInMethods from "@/hooks/useSignInMethods";

const titles = {
  methods: "Sign in to Visionary", email: "Enter your email", password: "Enter your password",
  verification: "Confirm your email address", phone: "Sign in with your phone",
};

export default function Login() {
  const { user, isAuthenticated, isLoadingAuth, signInViaEmailPassword, authError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { view, email, openStep, setEmail, entryKey, isCurrent, role } = useIdentityEntry();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [badCredentials, setBadCredentials] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const passwordInput = useRef(null);
  const { phone: phoneEnabled } = useSignInMethods();

  useEffect(() => {
    setPassword("");
    setError("");
    setBadCredentials(false);
  }, [entryKey]);

  if (isLoadingAuth) return <div data-font-surface="product" role="status" aria-label="Loading your account" className="min-h-screen grid place-items-center"><Spinner /></div>;
  if (isAuthenticated) return <Navigate to={authDestination(user)} replace />;

  function go(next) {
    setError("");
    setBadCredentials(false);
    setPassword("");
    openStep(next);
  }

  async function signIn(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setBadCredentials(false);
    try {
      const profile = await signInViaEmailPassword(email, password);
      if (isCurrent()) navigate(authDestination(profile), { replace: true });
    } catch (cause) {
      if (!isCurrent()) return;
      if (cause.code === "auth/email-not-verified") go("verification");
      else {
        setError(authErrorMessage(cause, "Sign-in could not finish. Please try again."));
        if (isCredentialError(cause)) {
          setBadCredentials(true);
          setPassword("");
          requestAnimationFrame(() => passwordInput.current?.focus());
        }
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const entrySymbol = role === "teacher" || role === "student" ? role : undefined;
  const methods = view === "methods" || (view === "phone" && !phoneEnabled);
  const account = view === "password" ?
    <AccountAddress email={email} disabled={busy} onChange={() => go("email")} /> : view === "verification" ? email : null;
  const subtitle = methods ? (role === "teacher" ? "Use the account you teach with." :
    role === "student" ? "Pick up where you left off in your classes." : null) :
    view === "email" ? "Use the email address for your Visionary account." : null;
  return <AuthLayout title={titles[methods ? "methods" : view]} supportingText={subtitle} step={view} agreement={methods}
    artwork={methods && !entrySymbol && <ClassBooks />}
    symbol={methods ? entrySymbol : view === "verification" ? "mail" : undefined} accountInfo={account}
    footer={methods && <>New to Visionary? <Link to={authLink("/register", location)}>Create an account</Link></>}>
    <BillingAuthNotice action={view === "verification" ? "Verify your email" : "Sign in"} />
    {methods && <div className="identity-stack">
      <AuthMethods phoneEnabled={phoneEnabled} onEmail={() => go("email")} onPhone={() => go("phone")} />
      {authError && <p role="alert" className="identity-error">{authError.message}</p>}
      <Link className="identity-link" to={authLink("/forgot-user-id", location)}>Forgot your sign-in email?</Link>
    </div>}
    {view === "email" && <div className="identity-stack">
      <form className="identity-form" onSubmit={event => { event.preventDefault(); go("password"); }}>
        <InputField label="Email address" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required autoFocus />
        <button type="submit" className={primaryBtnClass + " identity-primary"}>Continue</button>
      </form>
      <div className="identity-actions">
        <Link className="identity-link" to={authLink("/forgot-user-id", location)}>Forgot your sign-in email?</Link>
        <BackButton onClick={() => go("methods")} label="Other sign-in methods" />
      </div>
    </div>}
    {view === "password" && <div className="identity-stack">
      <form className="identity-form" onSubmit={signIn}>
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        <GooglePasswordField label="Password" autoComplete="current-password" inputRef={passwordInput} autoFocus required
          value={password} onChange={event => {
            setPassword(event.target.value);
            if (badCredentials) {
              setBadCredentials(false);
              setError("");
            }
          }} disabled={busy} invalid={badCredentials} describedBy={error ? "login-error" : undefined}>
          {error && <p id="login-error" role="alert" className="identity-error"><CircleAlert aria-hidden="true" size={17} />{error}</p>}
        </GooglePasswordField>
        <button type="submit" disabled={busy} className={primaryBtnClass + " identity-primary"}>{busy && <Spinner />}{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <div className="identity-actions"><Link className="identity-link" to={authLink("/forgot-password", location)} state={{ email }}>Forgot password?</Link>
        <button type="button" disabled={busy} className="identity-link" onClick={() => go("methods")}>Other sign-in methods</button></div>
    </div>}
    {view === "verification" && <EmailVerification email={email} onRestart={() => go("email")} onVerified={profile => navigate(authDestination(profile), { replace: true })} />}
    {view === "phone" && phoneEnabled && <PhoneAuth onBack={() => go("methods")} />}
  </AuthLayout>;
}

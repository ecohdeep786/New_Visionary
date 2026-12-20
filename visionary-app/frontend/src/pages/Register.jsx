import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useLocation } from "react-router-dom";
import { firebaseAuth } from '@/api/firebase/authAdapter';
import AuthLayout from "@/components/AuthLayout";
import { AuthMethods } from "@/components/SocialAuthButtons";
import BillingAuthNotice from "@/components/auth/BillingAuthNotice";
import EmailVerification from "@/components/auth/EmailVerification";
import PhoneAuth from "@/components/auth/PhoneAuth";
import ClassBooks from "@/components/ui/ClassBooks";
import { AccountAddress, BackButton, GooglePasswordField, InputField, Spinner, primaryBtnClass } from "@/components/auth/AuthUI";
import { authDestination, authLink } from "@/lib/authReturnTo";
import { authErrorMessage } from "@/lib/authErrors";
import { useAuth } from "@/lib/AuthContext";
import useIdentityEntry from "@/hooks/useIdentityEntry";
import useSignInMethods from "@/hooks/useSignInMethods";

const titles = {
  methods: "Create a Visionary account", email: "What’s your email?", password: "Create a password",
  verification: "Confirm your email address", phone: "Continue with your phone",
};

export default function Register() {
  const { user, isAuthenticated, isLoadingAuth, authError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { view, email, openStep, setEmail, entryKey, isCurrent, role } = useIdentityEntry();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [deliveryMessage, setDeliveryMessage] = useState("");
  const [invalidField, setInvalidField] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [requirements, setRequirements] = useState(["Use at least 6 characters."]);
  const lock = useRef(false);
  const confirmation = useRef(null), firstPassword = useRef(null);
  const { phone: phoneEnabled } = useSignInMethods();

  useEffect(() => {
    setError("");
    setPassword("");
    setConfirm("");
    setDuplicate(false);
    setInvalidField("");
  }, [entryKey]);

  if (isLoadingAuth) return <div data-font-surface="product" role="status" aria-label="Loading your account" className="min-h-screen grid place-items-center"><Spinner /></div>;
  if (isAuthenticated) return <Navigate to={authDestination(user)} replace />;

  function go(next) {
    setDeliveryMessage("");
    setError("");
    setInvalidField("");
    setDuplicate(false);
    setPassword("");
    setConfirm("");
    openStep(next);
  }
  async function register(event) {
    event.preventDefault();
    if (lock.current) return;
    setDuplicate(false);
    setInvalidField("");
    setError("");
    if (password.length < 6) {
      setInvalidField("password"); setError("Use at least 6 characters for your password."); firstPassword.current?.focus(); return;
    }
    if (password !== confirm) {
      setInvalidField("confirm"); setError("Passwords don’t match. Enter the same password in both fields."); confirmation.current?.focus(); return;
    }
    lock.current = true;
    setBusy(true);
    try {
      await firebaseAuth.register({ email, password });
      go("verification");
    } catch (cause) {
      if (!isCurrent()) return;
      if (cause.registrationCreated) {
        go("verification");
        setDeliveryMessage(authErrorMessage(cause, "Your account was created. Request a new verification email to continue."));
        return;
      }
      if (Array.isArray(cause.requirements)) {
        setRequirements(cause.requirements); setInvalidField("password");
      }
      setDuplicate(cause.code === "auth/email-already-in-use");
      setError(authErrorMessage(cause, "Your account could not be created. Please try again."));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const entrySymbol = role === "teacher" || role === "student" ? role : undefined;
  const methods = view === "methods" || (view === "phone" && !phoneEnabled);
  const subtitle = methods ? (role === "teacher" ? "Set up your classes and share work with students." :
    role === "student" ? "Join your classes and save your progress." : "Choose how you’ll sign in to Visionary.") :
    view === "email" ? "We’ll send a verification link to this address." : null;
  const account = view === "password" ? <AccountAddress email={email} disabled={busy} onChange={() => go("email")} /> :
    view === "verification" ? email : null;

  function editPassword(setValue, value) {
    setValue(value);
    if (!duplicate) { setError(""); setInvalidField(""); }
  }

  return <AuthLayout title={titles[methods ? "methods" : view]} supportingText={subtitle} step={view} agreement={methods || view === "password"}
    artwork={methods && !entrySymbol && <ClassBooks />}
    symbol={methods ? entrySymbol : view === "verification" ? "mail" : undefined}
    accountInfo={account}
    footer={methods && <>Already have an account? <Link to={authLink("/login", location)}>Sign in</Link></>}>
    <BillingAuthNotice action={view === "verification" ? "Verify your email" : "Create an account"} />
    {methods && <div className="identity-stack"><AuthMethods phoneEnabled={phoneEnabled} onEmail={() => go("email")} onPhone={() => go("phone")} />
      {authError && <p role="alert" className="identity-error">{authError.message}</p>}</div>}
    {view === "email" && <div className="identity-stack">
      <form className="identity-form" onSubmit={event => { event.preventDefault(); go("password"); }}>
        <InputField label="Email address" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} autoFocus required />
        <button type="submit" className={primaryBtnClass + " identity-primary"}>Continue</button>
      </form>
      <BackButton onClick={() => go("methods")} label="Other sign-in methods" />
    </div>}
    {view === "password" && <div className="identity-stack">
      <form className="identity-form" onSubmit={register}>
        <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
        <GooglePasswordField label="New password" autoComplete="new-password" autoFocus required value={password}
          inputRef={firstPassword} disabled={busy} onChange={event => editPassword(setPassword, event.target.value)} invalid={invalidField === "password"}
          describedBy={invalidField === "password" ? "password-requirements registration-error" : "password-requirements"}>
          <ul className="identity-hint" id="password-requirements">{requirements.map(item => <li key={item}>{item}</li>)}</ul>
        </GooglePasswordField>
        <InputField label="Confirm password" name="confirmPassword" type="password" autoComplete="new-password" value={confirm}
          inputRef={confirmation} disabled={busy} onChange={event => editPassword(setConfirm, event.target.value)} invalid={invalidField === "confirm"}
          describedBy={invalidField === "confirm" ? "registration-error" : undefined} required />
        {error && <p id="registration-error" role="alert" className="identity-error">{error}</p>}
        {duplicate && <div className="identity-actions"><Link className="identity-link" to={authLink("/login", location)} state={{ email }}>Sign in instead</Link>
          <Link className="identity-link" to={authLink("/forgot-password", location)} state={{ email }}>Reset password</Link></div>}
        <button type="submit" disabled={busy} className={primaryBtnClass + " identity-primary"}>{busy && <Spinner />}{busy ? "Creating account…" : "Create account"}</button>
      </form>
      <BackButton disabled={busy} onClick={() => go("methods")} label="Other sign-in methods" />
    </div>}
    {view === "verification" && <EmailVerification email={email} initialMessage={deliveryMessage} initialCooldown={deliveryMessage ? 0 : 60} onVerified={profile => navigate(authDestination(profile), { replace: true })} />}
    {view === "phone" && phoneEnabled && <PhoneAuth onBack={() => go("methods")} />}
  </AuthLayout>;
}

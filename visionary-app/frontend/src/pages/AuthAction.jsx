import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { firebaseAuth } from '@/api/firebase/authAdapter';
import AuthLayout from "@/components/AuthLayout";
import { primaryBtnClass, Spinner } from "@/components/auth/AuthUI";
import { authErrorMessage, invalidEmailAction } from "@/lib/authErrors";
import { emailActionDestination, emailActionLink } from "@/lib/authReturnTo";

function VerificationAction({ code, destination }) {
  const pending = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState(code ? "checking" : "invalid");
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!code) return;
    let active = true;
    setState("checking");
    setMessage("");
    // React can replay the effect. Consume a verification link once per attempt.
    if (pending.current?.attempt !== attempt) pending.current = { attempt, result: firebaseAuth.applyEmailVerification(code) };
    pending.current.result.then(() => { if (active) setState("success"); }).catch(cause => {
      if (!active) return;
      setState(invalidEmailAction(cause) ? "invalid" : "unavailable");
      setMessage(authErrorMessage(cause));
    });
    return () => { active = false; };
  }, [code, attempt]);

  const title = { checking: "Verifying your email", invalid: "Check your verification link", success: "Email verified", unavailable: "Try verification again" };
  return <AuthLayout title={title[state]} symbol={state === "success" ? "done" : state === "checking" ? "mail" : "retry"}>
    <div className="identity-stack">
      {state === "checking" && <p role="status" className="identity-note flex items-center gap-2"><Spinner /> Checking your link…</p>}
      {state === "success" && <p role="status" className="identity-note">You can sign in now. If your registration tab is still open, return there to continue setting up your account.</p>}
      {state === "invalid" && <p role="alert" className="identity-error">{message ? "This verification link is invalid, expired or already used." : "This link is incomplete."} Sign in to continue or request another verification email.</p>}
      {state === "unavailable" && <><p role="alert" className="identity-error">{message}</p>
        <button type="button" className={primaryBtnClass + " identity-primary"} onClick={() => setAttempt(value => value + 1)}>Try again</button></>}
      {state !== "checking" && <Link to={emailActionLink("/login", destination)}
        className={state === "unavailable" ? "identity-link" : primaryBtnClass + " identity-primary"}>Sign in</Link>}
    </div>
  </AuthLayout>;
}

export default function AuthAction() {
  const [search] = useSearchParams();
  const mode = search.get("mode");
  const code = search.get("oobCode");
  const destination = emailActionDestination();
  if (mode === "resetPassword") {
    const path = code ? "/reset-password?oobCode=" + encodeURIComponent(code) : "/reset-password";
    return <Navigate to={emailActionLink(path, destination)} replace />;
  }
  const verification = mode === "verifyEmail" ? code : null;
  return <VerificationAction key={verification || "incomplete"} code={verification} destination={destination} />;
}

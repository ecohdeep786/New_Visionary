import { Link, useLocation } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { primaryBtnClass } from "@/components/auth/AuthUI";
import { authLink } from "@/lib/authReturnTo";

export default function ForgotUserId() {
  const location = useLocation();
  return <AuthLayout symbol="find" title="Find your sign-in email">
    <div className="identity-stack">
      <p className="identity-note">Look for a verification email from Visionary. Sign in with the address that received it.</p>
      <p className="identity-note">If you used Google, choose the same Google account when you sign in.</p>
      <Link to={authLink("/login", location)} className={primaryBtnClass + " identity-primary"}>Back to sign in</Link>
      <Link to={authLink("/forgot-password", location)} className="identity-link">I know my email. Reset my password</Link>
    </div>
  </AuthLayout>;
}

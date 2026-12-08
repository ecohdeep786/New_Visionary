import { Link, useLocation } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { primaryBtnClass } from "@/components/auth/AuthUI";
import { authLink } from "@/lib/authReturnTo";

export default function ForgotUserId() {
  const location = useLocation();
  return <AuthLayout title="Find your sign-in email">
    <div className="identity-stack">
      <p className="identity-note">Search your inboxes for a Visionary verification email. The address that received it is the one to use when you sign in.</p>
      <p className="identity-note">If you used Google, choose Continue with Google and select the same Google account.</p>
      <Link to={authLink("/login", location)} className={primaryBtnClass + " identity-primary"}>Back to sign in</Link>
      <Link to={authLink("/forgot-password", location)} className="identity-link">I know my email. Reset my password</Link>
    </div>
  </AuthLayout>;
}

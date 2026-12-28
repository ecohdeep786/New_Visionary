import { useRef, useState } from 'react';
import { Mail, Phone } from 'lucide-react';
import GoogleIcon from "@/components/GoogleIcon";
import { useAuth } from '@/lib/AuthContext';
import { useNavigate } from 'react-router-dom';
import { authDestination } from '@/lib/authReturnTo';
import { authErrorMessage } from '@/lib/authErrors';
import { signInMethods } from '@/api/firebase/signInMethods';
import { AuthDivider, outlineBtnClass, primaryBtnClass } from '@/components/auth/AuthUI';

export default function SocialAuthButtons() {
  const { signInWithProvider } = useAuth();
  const navigate = useNavigate();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const handleSocial = async (provider) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setError('');
    try {
      navigate(authDestination(await signInWithProvider(provider)), { replace: true });
    } catch (cause) { setError(authErrorMessage(cause, 'Sign-in could not finish. Please try again.')); }
    finally { pending.current = false; setBusy(false); }
  };

  return (
    <div>
      <button type="button" disabled={busy || !signInMethods.google} onClick={() => handleSocial("google")} className={outlineBtnClass + " identity-provider"}>
        <GoogleIcon className="w-5 h-5" /> {busy ? "Opening Google…" : "Continue with Google"}
      </button>
      {error && <p role="alert" className="mt-3 text-sm text-[#e30000]">{error}</p>}
    </div>
  );
}
export function AuthMethods({ onEmail, onPhone, phoneEnabled }) {
  const staging = import.meta.env.DEV && import.meta.env.VITE_FIREBASE_PROJECT_ID === 'visionary-product-dev-174851';
  const googleEnabled = signInMethods.google && (!staging || import.meta.env.VITE_FIREBASE_GOOGLE_ENABLED === 'true');
  return <div className="identity-options">
    <button type="button" className={primaryBtnClass + " identity-primary"} onClick={onEmail}>
      <Mail size={18} aria-hidden="true" /> Continue with Email
    </button>
    {(googleEnabled || phoneEnabled) && <AuthDivider />}
    {googleEnabled && <SocialAuthButtons />}
    {phoneEnabled && <button type="button" className={outlineBtnClass + " identity-provider"} onClick={onPhone}>
      <Phone size={17} aria-hidden="true" /> Continue with phone
    </button>}
  </div>;
}

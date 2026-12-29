import { useEffect, useState } from 'react';
import { firebaseConfigFromEnvironment, firebaseEmulatorFromEnvironment } from '@/api/firebase/config';

// Phone sign-in needs a secure browser origin for reCAPTCHA. HTTPS always
// qualifies, and browsers treat loopback hosts (including the role hosts
// student.localhost and teacher.localhost used by the local product) as secure.
function securePhoneOrigin() {
  const { protocol, hostname } = window.location;
  const loopback = hostname === 'localhost' || hostname.endsWith('.localhost')
    || hostname === '127.0.0.1' || hostname === '[::1]';
  return protocol === 'https:' || (protocol === 'http:' && loopback);
}

export default function useSignInMethods() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let supported = securePhoneOrigin();
    // Keep the local emulator fallback out of ordinary release sign-in.
    // The explicit test realm still validates its demo project and loopback URL.
    if (!supported && (import.meta.env.DEV || import.meta.env.VITE_FIREBASE_EMULATOR_TEST_ENABLED === 'true')) {
      try { supported = !!firebaseEmulatorFromEnvironment(import.meta.env, firebaseConfigFromEnvironment(import.meta.env)); }
      catch { supported = false; }
    }
    if (supported) fetch('/api/auth/methods', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
      .then(async response => response.ok ? response.json() : null)
      .then(methods => { if (!controller.signal.aborted) setPhone(methods?.phone === true); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return { phone };
}

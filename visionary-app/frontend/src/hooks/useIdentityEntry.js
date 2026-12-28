import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { setupRole } from "@/lib/authReturnTo";
import { useHydrated } from "./useHydrated";

const steps = new Set(["methods", "email", "password", "verification", "phone"]);
const useEntryEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// Keep only the current task and email in this tab's navigation entry.
// Passwords, codes and provider responses stay in the mounted form.
export default function useIdentityEntry() {
  const location = useLocation();
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const entry = hydrated ? location.state : null;
  const address = typeof entry?.email === "string" ? entry.email.slice(0, 320) : "";
  const requested = entry?.identityStep;
  let view = steps.has(requested) ? requested : address ? "email" : "methods";
  if ((view === "password" || view === "verification") && !address) view = "email";
  const [draft, setEmail] = useState(address);
  const activeEntry = useRef(location.key);
  useEntryEffect(() => {
    activeEntry.current = location.key;
    return () => { activeEntry.current = null; };
  }, [location.key]);
  const isCurrent = () => activeEntry.current === location.key;

  useEffect(() => {
    if (address || view === "methods") setEmail(address);
  }, [location.key, address, view]);

  const email = view === "email" ? draft : address;
  function openStep(next) {
    if (!isCurrent()) return;
    navigate(location.pathname + location.search, {
      state: { identityStep: next, email: (view === "email" ? draft : address).trim() },
    });
  }
  const role = setupRole(hydrated ? window.location : location);
  return { view, email, setEmail, openStep, isCurrent, entryKey: location.key, role };
}

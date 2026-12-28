// Shared by the auth pages (Login, Register, and any page that resumes a flow
// after sign-in, e.g. the MCP OAuth consent page). Keep the redirect
// validation in one place — it is security-sensitive and easy to drift.
import { billingPath, billingSelection } from './billingIntent.js';
import { setupRoles } from './productSetup.js';

const browserLocation = () => globalThis.window?.location ?? { pathname: '/', search: '', origin: 'https://visionary.org.in' };

export function setupRole(location = browserLocation()) {
  const values = new URLSearchParams(location.search).getAll('setupRole');
  if (values.length) return values.length === 1 && Object.hasOwn(setupRoles, values[0]) ? values[0] : undefined;
  // The two local product sites can be opened directly, without a persona link.
  // This hint selects copy and a default in setup. The server owns membership.
  if (location.hostname === 'teacher.localhost') return 'teacher';
  if (location.hostname === 'student.localhost') return 'student';
  return undefined;
}

function withSetupRole(path, role) {
  if (!role || !Object.hasOwn(setupRoles, role)) return path;
  return path + (path.includes('?') ? '&' : '?') + 'setupRole=' + encodeURIComponent(role);
}

export function personaAuthLink(path, pathname) {
  if (path !== '/register' && path !== '/login' && path !== '/onboarding') return path;
  const role = pathname.replace(/^\/|\/$/g, '');
  return withSetupRole(path, role);
}

// Resolve ?returnTo= to a safe same-origin path, else the signed-in workspace.
//
// The same-origin check alone is not enough: a value like /.//evil.com or
// /\evil.com parses same-origin but normalizes to a protocol-relative
// //evil.com when assigned to location.href — an open redirect. So require the
// resolved path to be exactly one leading slash (no "//" prefix, no backslash).
export function safeReturnTo(location = browserLocation()) {
  let raw = new URLSearchParams(location.search).get("returnTo");
  if (!raw) {
    const selected = billingSelection(location.search);
    if (selected) raw = billingPath(selected.plan, selected.interval);
    else if (location.pathname === '/dashboard/subscription') raw = location.pathname + location.search;
    /* Deep-link recovery (F-01): the sign-in handoff navigates twice — the
     * auth-state re-render Navigate consumes ?returnTo first, then the submit
     * handler re-resolves from the already-recovered dashboard path. On a
     * dashboard path the current path IS the intended destination, so a lost
     * returnTo must never clobber it with the default. Routed through the
     * same validation and app-param stripping as an explicit returnTo. */
    else if (location.pathname?.startsWith('/dashboard/')) raw = location.pathname + location.search;
    else return "/dashboard/home";
  }
  try {
    const origin = location.origin ?? browserLocation().origin;
    const url = new URL(raw, origin);
    if (url.origin !== origin) return "/dashboard/home";
    // Strip app-bootstrap params: app-params.js persists these from the URL into
    // localStorage before the SDK initializes, so a crafted returnTo could
    // otherwise poison the freshly issued session — repointing the app at an
    // attacker's backend (app_base_url/app_id/functions_version) or overwriting
    // the token. Normal app-flow params (e.g. the OAuth consent ctx) are kept.
    // The full app-params.js bootstrap set (src/lib/app-params.js) — any of
    // these in a crafted returnTo would be persisted at next load.
    for (const p of ["access_token", "clear_access_token", "app_id", "app_base_url", "functions_version", "from_url"]) {
      url.searchParams.delete(p);
    }
    const path = url.pathname + url.search;
    if (url.pathname !== '/onboarding/verification' && !url.pathname.startsWith("/dashboard/")) return "/dashboard/home";
    if (url.pathname === '/onboarding/verification') return url.pathname;
    if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return "/dashboard/home";
    return path;
  } catch {
    return "/dashboard/home";
  }
}

export function authDestination(profile) {
  if (!profile?.id) throw Object.assign(new Error('Your saved account could not be loaded. Please retry.'), { code: 'auth/profile-unavailable' });
  const destination = safeReturnTo();
  return profile.onboarding_complete === true || destination === '/onboarding/verification' ? destination : withSetupRole(linkForDestination('/onboarding', destination), setupRole());
}

export function linkForDestination(path, destination) {
  return destination === '/dashboard/home' ? path : `${path}${path.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(destination)}`;
}

export function authLink(path, location = browserLocation()) {
  return withSetupRole(linkForDestination(path, safeReturnTo(location)), setupRole(location));
}

// An email can be opened on a different browser. Keep private query data in the
// initiating tab; send only the workspace section or an explicit plan selection.
export function emailContinueUrl() {
  const origin = window.location.origin;
  const target = new URL(safeReturnTo(), origin);
  let destination = target.pathname === '/onboarding/verification' || /^\/dashboard\/[a-z-]+$/.test(target.pathname) ? target.pathname : "/dashboard/home";
  const selection = target.pathname === "/dashboard/subscription" && billingSelection(target.search);
  if (selection) destination = billingPath(selection.plan, selection.interval);
  return new URL(withSetupRole(linkForDestination('/login', destination), setupRole()), origin).href;
}

function emailActionContinuation() {
  const location = browserLocation();
  const query = new URLSearchParams(location.search);
  if (query.has('returnTo') || !query.has('continueUrl')) return location;
  try {
    const next = new URL(query.get('continueUrl'));
    if (next.origin === location.origin && next.pathname === '/login') return next;
  } catch {
    // The email action can finish even if there is no valid continuation.
  }
  return undefined;
}

export function emailActionDestination() {
  const continuation = emailActionContinuation();
  return continuation ? safeReturnTo(continuation) : '/dashboard/home';
}

export function emailActionLink(path, destination = emailActionDestination()) {
  const continuation = emailActionContinuation();
  return withSetupRole(linkForDestination(path, destination), continuation && setupRole(continuation));
}

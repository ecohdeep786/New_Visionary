// A routing preference on the two private worktree hosts. Never a credential.
// Freeze it per page so an editor open in another tab keeps its original destination.
const development = import.meta.env?.DEV && typeof document !== 'undefined'
  && ['student.localhost:5197', 'teacher.localhost:5198'].includes(window.location.host);
const preference = 'visionary-dev-apps=computer';
function selected() {
  if (!development) return false;
  try { return document.cookie.split(/;\s*/).includes(preference); }
  catch { return null; }
}
const computer = selected();

export function computerWorkspace() { return computer === true; }

export function workspaceChooserAvailable() {
  return Boolean(development && (computer || document.querySelector('meta[name="visionary-computer-apps"]')));
}

export function switchWorkspaceStorage() {
  if (!workspaceChooserAvailable()) return false;
  try { document.cookie = preference + '; Path=/; SameSite=Strict; Max-Age=' + (computer ? '0' : '2592000'); }
  catch { return false; }
  const next = selected();
  if (next === null || next === computer) return false;
  window.location.assign('/dashboard/home');
  return true;
}

export function workspaceRequestHeaders(base, path) {
  if (base !== '/api' || !/^\/workspaces\/[^/?]+\/(?:apps|files)(?:[/?]|$)/.test(path)) return {};
  if (computer === null) throw Error('Workspace storage preference unavailable.');
  return computer ? { 'X-Visionary-Workspace-Storage': 'computer' } : {};
}

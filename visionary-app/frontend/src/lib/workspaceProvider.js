// The two development origins use the private hosted workspace. An old
// computer preference must never select a provider, even across reloads.
export const hostedWorktree = import.meta.env?.VITE_HOSTED_WORKTREE === 'true'
  || (typeof window !== 'undefined' && ['student.localhost:5197', 'teacher.localhost:5198'].includes(window.location?.host));

// Keep the shared editor contract. These hosts offer no storage switch.
export function computerWorkspace() { return false; }
export function workspaceChooserAvailable() { return false; }
export function switchWorkspaceStorage() { return false; }

export function workspaceRequestHeaders(base, path) {
  if (!hostedWorktree || base !== '/api' || !/^\/workspaces\/[^/?]+\/(?:apps|files)(?:[/?]|$)/.test(path)) return {};
  return { 'X-Visionary-Workspace-Storage': 'hosted' };
}

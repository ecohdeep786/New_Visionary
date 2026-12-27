// The two development origins use the private hosted workspace. An old
// computer preference must never select a provider, even across reloads.
export const hostedOrigin = host => ['student.localhost:5197', 'teacher.localhost:5198'].includes(host);
export const hostedWorktree = import.meta.env?.VITE_HOSTED_WORKTREE === 'true'
  || (typeof window !== 'undefined' && hostedOrigin(window.location?.host));

export function recommendationsPaused(role, host) {
  return (hostedWorktree || hostedOrigin(host)) && ['student', 'teacher'].includes(role);
}

// Keep the shared editor contract. These hosts offer no storage switch.
export function computerWorkspace() { return false; }
export function workspaceChooserAvailable() { return false; }
export function switchWorkspaceStorage() { return false; }

export function workspaceRequestHeaders(base, path) {
  if (!hostedWorktree || base !== '/api' || !/^\/workspaces\/[^/?]+\/(?:apps|files)(?:[/?]|$)/.test(path)) return {};
  return { 'X-Visionary-Workspace-Storage': 'hosted' };
}

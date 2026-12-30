import { createContext, useContext } from 'react';
import { hostedOrigin, hostedWorktree } from './workspaceProvider';

// During SSR there is no window. Keep the host local to this render, without
// adding it to session data or using it as authority for an API request.
export const WorkspaceHostContext = createContext(undefined);

export function useHostedWorktree() {
  const host = useContext(WorkspaceHostContext);
  return hostedWorktree || hostedOrigin(host);
}

import { createContext } from 'react';
import { onlineManager } from '@tanstack/react-query';

export const WorkspaceWriteContext = createContext(null);

export function workspaceWriteAllowed(status) {
  return status === null || status === 'ready' && onlineManager.isOnline();
}

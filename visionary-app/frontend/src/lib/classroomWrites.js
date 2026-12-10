import { createContext } from 'react';
import { onlineManager } from '@tanstack/react-query';

export const ClassroomWriteContext = createContext(null);

export function classroomWriteAllowed(status) {
  return status === null || status === 'ready' && onlineManager.isOnline();
}

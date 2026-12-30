import { createContext, useContext, useState } from 'react';

// Conversations are temporary and scoped to the current account + workspace.
// Only aggregate checks and the reading position survive closing the tab.
const Memory = createContext(null);
export function StudyMemory({children}) {
  const [sessions] = useState(() => new Map());
  return <Memory.Provider value={sessions}>{children}</Memory.Provider>;
}
export function useStudyMemory() { return useContext(Memory); }

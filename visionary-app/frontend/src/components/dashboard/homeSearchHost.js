import { createContext } from 'react';

// The shell owns placement. Only the active Home owns its search data and keyboard handler.
export const HomeSearchHost = createContext(null);

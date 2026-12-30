import { createContext } from 'react';

// A development refresh of membership or publication observers must not
// separate a mounted provider from consumers using the previous context.
// Only the context identity is shared. Values stay in each keyed provider.
export const ConnectedWorkspaceContext = createContext(null);

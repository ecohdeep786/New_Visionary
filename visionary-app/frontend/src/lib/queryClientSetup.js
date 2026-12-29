/* The real query client — lives in its own chunk so @tanstack/query-core
 * and react-query stay out of the entry graph. query-client.js dynamically
 * imports this module on first need (the dashboard provider chunk pulls the
 * same module, so there is no extra round trip on dashboard navigation). */
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { setQueryClient } from './query-client.js';

const accessLost = error => [401, 403, 404, 410].includes(error?.status)
	|| ['curriculum_source_changed', 'edition_changed'].includes(error?.code);

export const createQueryClient = () => new QueryClient({
	queryCache: new QueryCache({
		onError(error, query) {
			// Preserve the failure and any feature-specific null marker. A later
			// transient outage must never restore a denied or withdrawn result.
			if (accessLost(error) && query.state.error === error && query.state.data != null) {
				query.setState({ data: undefined, dataUpdatedAt: 0 });
			}
		},
	}),
	defaultOptions: {
		queries: {
			refetchOnWindowFocus: false,
			retry: (failures, error) => failures < 1 && !accessLost(error),
			// Cache data for 5 minutes to avoid unnecessary refetches on quick navigation
			staleTime: 5 * 60 * 1000,
			gcTime: typeof window === 'undefined' ? Infinity : 10 * 60 * 1000,
		},
	},
});

export const queryClientInstance = typeof window === 'undefined' ? null : createQueryClient();
if (queryClientInstance) setQueryClient(queryClientInstance);

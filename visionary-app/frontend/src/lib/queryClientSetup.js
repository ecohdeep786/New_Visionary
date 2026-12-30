/* The real query client — lives in its own chunk so @tanstack/query-core
 * and react-query stay out of the entry graph. query-client.js dynamically
 * imports this module on first need (the dashboard provider chunk pulls the
 * same module, so there is no extra round trip on dashboard navigation). */
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { setQueryClient } from './query-client.js';

const accessLost = error => [401, 403, 404, 410].includes(error?.status)
	|| ['curriculum_source_changed', 'edition_changed'].includes(error?.code);

const lessonReads = new Set(['classroom-preparations', 'classroom-preparation', 'teaching-subjects']);

function dashboardCache() {
	const cache = new QueryCache({
		onError(error, query) {
			if (query.state.error !== error) return;
			const [root, person, kind, workspace] = query.queryKey;
			const lesson = root === 'account' && lessonReads.has(kind);
			// A changed account on a lesson GET also invalidates the other pages,
			// draft detail and derived subject links. Leave write conflicts alone.
			if (lesson && (error?.status === 409 || error?.code === 'workspace_unavailable')) {
				for (const related of cache.findAll({ queryKey: ['account', person] })) {
					const [, , type, scope] = related.queryKey;
					if (scope !== workspace || !lessonReads.has(type)) continue;
					if (related !== query) void related.cancel({ silent: true });
					const failure = related.state.error?.retryAt > Date.now() ? related.state.error : error;
					related.setState({ data: undefined, dataUpdatedAt: 0, error: failure, status: 'error', fetchStatus: 'idle' });
				}
				return;
			}
			// Preserve the failure and any feature-specific null marker. A later
			// transient outage must never restore a denied or withdrawn result.
			if ((accessLost(error) || (lesson && error?.status === 400)) && query.state.data != null) {
				query.setState({ data: undefined, dataUpdatedAt: 0 });
			}
		},
	});
	return cache;
}

export const createQueryClient = () => new QueryClient({
	queryCache: dashboardCache(),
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

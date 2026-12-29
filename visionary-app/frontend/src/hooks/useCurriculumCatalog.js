import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { readFailure } from '../lib/readRecovery.js';
import { useHydrated } from './useHydrated.js';

export function useCurriculumCatalog(client, { releaseId, topicId, query, after }, initial) {
  const hydrated = useHydrated();
  const [attempt, reload] = useReducer(count => count + 1, 0);
  // Two visits to the same selection are separate reads. Going back while
  // another request is pending must not reveal the previous visit's material.
  const request = useMemo(() => ({ client, selection: { releaseId, topicId, query, after }, attempt }),
    [client, releaseId, topicId, query, after, attempt]);
  // The server response belongs only to the first hydration of this document.
  const seed = useRef(!hydrated && initial ? request : null);
  const [read, setRead] = useState(() => !hydrated && initial ? { request, view: initial } : null);
  useEffect(() => {
    if (seed.current === request) return;
    seed.current = null;
    const controller = new AbortController();
    request.client.curriculumCatalog(request.selection, controller.signal).then(data => {
      if (!controller.signal.aborted) setRead({ request, view: { data } });
    }, error => {
      if (!controller.signal.aborted) setRead({ request, view: { failure: readFailure(error),
        unavailable: [400, 401, 403, 404, 409].includes(error?.status), failed: true } });
    });
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') reload(); };
    const restored = event => { if (event.persisted) reload(); };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    window.addEventListener('pageshow', restored);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
      window.removeEventListener('pageshow', restored);
    };
  }, []);

  return { view: read?.request === request ? read.view : null, reload };
}

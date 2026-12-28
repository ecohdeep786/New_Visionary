// Detail retrieval is read-only. Never repeat a write, denial or account
// change. The transport already retries an interrupted GET once immediately.
export function retryNativeDetail(failures, error, computerMode) {
  if (!computerMode || failures !== 0 || error?.name === 'AbortError') return false;
  const status = error?.status ?? error?.response?.status;
  return [502, 503, 504].includes(status) || (!status && error?.name === 'TimeoutError');
}

export function nativeLoadIssue(error) {
  const status = error?.status ?? error?.response?.status;
  if (status === 401 || status === 409 || error?.code === 'workspace_unavailable') return 'workspace';
  if (status === 429) return 'limited';
  if (status === 403 || status === 404 || status === 410) return 'access';
  return 'temporary';
}

/* Reference basis: Apple HIG /feedback — distinguish pending, offline, failed
 * and last-confirmed states without turning unknown data into an empty record. */
export function connectedReadState(query) {
  const hasData = query.data !== undefined;
  if (query.isPaused) return hasData ? 'paused-with-data' : 'paused-empty';
  if (query.isPending) return 'pending';
  if (query.isError) return hasData ? 'error-with-data' : 'error-empty';
  return 'ready';
}

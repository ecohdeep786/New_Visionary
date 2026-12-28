export function privateRead(denied, read) {
  return async context => {
    const { client, queryKey, signal } = context;
    try {
      return await read(context);
    } catch (error) {
      // Query keeps the previous success through errors. A later outage must
      // never reveal that snapshot after permission has been withdrawn.
      if (!signal.aborted && denied(error)) client.setQueryData(queryKey, null);
      throw error;
    }
  };
}

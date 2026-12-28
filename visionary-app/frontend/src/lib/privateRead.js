export function privateRead(denied, read, relatedKey) {
  return async context => {
    const { client, queryKey, signal } = context;
    try {
      return await read(context);
    } catch (error) {
      // Query keeps the previous success through errors. A later outage must
      // never reveal that snapshot after permission has been withdrawn.
      if (!signal.aborted && denied(error)) {
        client.setQueryData(queryKey, null);
        if (relatedKey) {
          // A list can lose access while a related detail request is still in flight.
          const related = { queryKey: relatedKey };
          void client.cancelQueries(related);
          client.setQueriesData(related, null);
        }
      }
      throw error;
    }
  };
}

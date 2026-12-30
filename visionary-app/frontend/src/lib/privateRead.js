export function privateRead(denied, read, ...relatedKeys) {
  return async context => {
    const { client, queryKey, signal } = context;
    try {
      return await read(context);
    } catch (error) {
      // Query keeps the previous success through errors. A later outage must
      // never reveal that snapshot after permission has been withdrawn.
      if (!signal.aborted && denied(error)) {
        client.setQueryData(queryKey, null);
        for (const relatedKey of relatedKeys) {
          if (!relatedKey) continue;
          // A list can lose access while a related detail request is still in flight.
          const related = { queryKey: relatedKey };
          void client.cancelQueries(related);
          for (const query of client.getQueryCache().findAll(related)) {
            // Clearing a snapshot must not reset an existing retry limit or denial.
            if (query.state.error) query.setState({ data: null });
            else client.setQueryData(query.queryKey, null);
          }
        }
      }
      throw error;
    }
  };
}

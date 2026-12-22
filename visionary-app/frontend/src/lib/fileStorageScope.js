// Never assume the connected service owns an ID or a search term while
// storage is unresolved. Older connected File servers omit storageLocation.
export function hostedFileQuery(query) {
  if (!query?.isSuccess || query.isPaused || query.isFetching || query.isError || !query.data) return false;
  const pages = query.data.pages ?? [query.data];
  return Array.isArray(pages) && pages.length > 0 &&
    pages.every(page => page && page.computer !== true && (page.storageLocation === undefined || page.storageLocation === 'hosted'));
}

export function canOfferFileShare(query) {
  const pages = query?.data?.pages;
  return hostedFileQuery(query) || Boolean(query?.isSuccess && !query.isPaused && !query.isError &&
    Array.isArray(pages) && pages.length && pages.every(page => page?.storageLocation === 'computer' && page.canShareLocally === true));
}

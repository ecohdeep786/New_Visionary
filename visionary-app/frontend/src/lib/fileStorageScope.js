// The server identifies the active provider on every page. The tab setting
// chooses the expected provider, never a grant to read or share an item.
function pagesFor(query) {
  if (!query?.isSuccess || query.isPaused || query.isFetching || query.isError || !query.data) return null;
  const pages = query.data.pages ?? [query.data];
  return Array.isArray(pages) && pages.length > 0 ? pages : null;
}

export function hostedFileQuery(query) {
  // Older online services omit storageLocation. A computer marker alone
  // must never turn into permission to send names or IDs to an online API.
  return Boolean(pagesFor(query)?.every(page => page && typeof page === 'object' && !Array.isArray(page)
    && page.computer !== true && (page.workspaceApps === undefined || page.workspaceApps === false) && (page.storageLocation === undefined || page.storageLocation === 'hosted')));
}

export function nativeFileQuery(query, computerMode = false) {
  if (!computerMode) return hostedFileQuery(query);
  return Boolean(pagesFor(query)?.every(page =>
    page?.storageLocation === 'computer' && page.workspaceApps === true));
}

export function canOfferFileShare(query, computerMode = false) {
  if (!computerMode && hostedFileQuery(query)) return true;
  return Boolean(pagesFor(query)?.every(page => page?.storageLocation === 'computer'
    && (computerMode ? page.workspaceApps === true : page.workspaceApps === false || page.workspaceApps === undefined)
    && page.canShareLocally === true));
}

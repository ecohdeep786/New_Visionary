// Callers decide which hosts and media types their editor supports.
export function youtubeTarget(url, { shortLink, allowLive = false }) {
  const values = url.searchParams.getAll('v');
  const path = url.pathname;
  let id;
  if (shortLink) id = /^\/([^/]+)\/?$/.exec(path)?.[1];
  else if (path === '/watch' || path === '/watch/') id = values[0];
  else {
    const match = /^\/(embed|shorts|live)\/([^/]+)\/?$/.exec(path);
    if (!match || (match[1] === 'live' && !allowLive)) return null;
    id = match[2];
  }
  if (!id || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
  // Every accepted URL is rendered as /embed/{id}, even a short link.
  if (id === 'videoseries' || id === 'live_stream') return null;
  return values.every(value => value === id) ? id : null;
}

export function vimeoTarget(url) {
  // Collection and channel identifiers can also be all digits. Only use the clip slot.
  const path = url.pathname;
  const player = /^\/video\/(\d{1,12})\/?$/.exec(path);
  if (player) return player[1];
  if (url.hostname.replace(/^www\./, '') !== 'vimeo.com') return null;
  return /^\/(?:(?:showcase|album)\/\d+\/video\/|groups\/[\w-]+\/videos\/|channels\/[\w-]+\/)?(\d{1,12})\/?$/.exec(path)?.[1] ?? null;
}

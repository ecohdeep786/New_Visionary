// Optional development recordings of authored lines, kept outside public/.
// Fetch only a fixed index and numeric clip paths. Do not transmit a question.
export function lessonClips(environment, locale) {
  if (locale !== 'en' || !environment.Audio || !environment.fetch) return null;
  const folder = '/lesson-audio.local/en/';
  let index;
  async function lookup(signal) {
    if (index) return index;
    const response = await environment.fetch(folder + 'index.json', {
      credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
    });
    if (!response.ok) throw Error('No local lesson audio');
    const data = await response.json();
    if (data?.version !== 1 || data.locale !== locale || !Array.isArray(data.lines) ||
        !data.lines.length || data.lines.length > 5000 || !data.lines.every(line => typeof line === 'string' && line.length)) {
      throw Error('Invalid lesson audio index');
    }
    signal.throwIfAborted();
    index = new Map(data.lines.map((line, n) => [line, n]));
    return index;
  }
  return async function play(lines, signal, playing) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 2) throw Error('Invalid lesson turn');
    const lookupTable = await lookup(signal);
    const ids = lines.map(line => lookupTable.get(line));
    if (!ids.every(Number.isInteger)) throw Error('No matching audio');
    for (const id of ids) {
      signal.throwIfAborted();
      await new Promise((resolve, reject) => {
        const clip = new environment.Audio();
        const clean = () => {
          signal.removeEventListener('abort', abort);
          clip.onplaying = clip.onended = clip.onerror = null;
          clip.pause();
          clip.removeAttribute('src');
          clip.load();
        };
        const abort = () => { clean(); reject(Error('Clip stopped')); };
        signal.addEventListener('abort', abort, { once: true });
        clip.onplaying = () => { if (!signal.aborted) playing(); };
        clip.onended = () => { clean(); resolve(); };
        clip.onerror = abort;
        clip.src = folder + id + '.wav';
        try { clip.play().catch(abort); } catch { abort(); }
      });
    }
  };
}

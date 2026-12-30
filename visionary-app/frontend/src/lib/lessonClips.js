// Optional dev recordings. Only the fixed English index is shared between
// playback and the recorded question. Never cache a query, a miss or audio.
const folder = '/lesson-audio.local/en/';
const manifests = new WeakMap();

async function load(environment, signal) {
  const response = await environment.fetch(folder + 'index.json', {
    credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal,
  });
  if (!response.ok) throw Error('No local lesson audio');
  const data = await response.json();
  signal.throwIfAborted();
  if (data?.version !== 1 || data.locale !== 'en' || !Array.isArray(data.lines) ||
      !data.lines.length || data.lines.length > 5000 || !data.lines.every(line => typeof line === 'string' && line.length)) {
    throw Error('Invalid lesson audio index');
  }
  return new Map(data.lines.map((line, n) => [line, n]));
}

async function lookup(environment, signal) {
  signal.throwIfAborted();
  let entry = manifests.get(environment);
  if (!entry) {
    entry = { readers: 0, controller: new AbortController() };
    manifests.set(environment, entry);
    const remove = () => { if (manifests.get(environment) === entry) manifests.delete(environment); };
    const deadline = AbortSignal.any([entry.controller.signal, AbortSignal.timeout(4000)]);
    entry.pending = load(environment, deadline).then(index => {
      entry.index = index;
      setTimeout(remove, 60000).unref?.();
      return index;
    }, error => { remove(); throw error; });
  }
  if (entry.index) return entry.index;
  entry.readers++;
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([entry.pending, cancelled]);
  } finally {
    signal.removeEventListener('abort', abort);
    entry.readers--;
    if (!entry.readers && !entry.index) {
      if (manifests.get(environment) === entry) manifests.delete(environment);
      entry.controller.abort();
    }
  }
}

export async function lessonClipId(environment, line, signal) {
  const index = await lookup(environment, signal);
  signal.throwIfAborted();
  const id = index.get(line);
  if (!Number.isInteger(id)) throw Error('No matching sample');
  return id;
}

export function lessonClips(environment, locale) {
  if (locale !== 'en' || !environment.Audio || !environment.fetch) return null;
  async function play(lines, signal, playing) {
    if (!Array.isArray(lines) || !lines.length || lines.length > 2) throw Error('Invalid lesson turn');
    const lookupTable = await lookup(environment, signal);
    const ids = lines.map(line => lookupTable.get(line));
    if (!ids.every(Number.isInteger)) throw Error('No matching audio');
    for (const id of ids) {
      signal.throwIfAborted();
      await new Promise((resolve, reject) => {
        const clip = new environment.Audio();
        let done = false;
        const clean = () => {
          if (done) return;
          done = true;
          signal.removeEventListener('abort', abort);
          clip.onplaying = clip.onended = clip.onerror = null;
          clip.pause();
          clip.removeAttribute('src');
          clip.load();
        };
        const abort = () => { clean(); reject(Error('Clip stopped')); };
        signal.addEventListener('abort', abort, { once: true });
        clip.onplaying = () => { if (!done && !signal.aborted) playing(); };
        clip.onended = () => { clean(); resolve(); };
        clip.onerror = abort;
        clip.src = folder + id + '.wav';
        try { clip.play().catch(abort); } catch { abort(); }
      });
    }
  }
  play.warm = () => {
    const controller = new AbortController();
    void lookup(environment, controller.signal).catch(() => {});
    return () => controller.abort();
  };
  return play;
}

// Tab and history restoration can leave an authenticated view in memory
// after membership or publication has changed. Ignore ordinary window focus.
export function watchWorkspaceReturn(refresh) {
  const visible = () => { if (document.visibilityState === 'visible') refresh(); };
  const restored = event => { if (event.persisted) refresh(); };
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', restored);
  return () => {
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('online', refresh);
    window.removeEventListener('pageshow', restored);
  };
}

// An open library can lose publication without a tab change. Use the learner
// library's 30s cadence, measured from the last successful response. Leave the
// search field mounted during renewal, but never retain data on a failed read.
export function watchPublishedRead(load, accept, fail, initial) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  function stop() {
    controller.abort();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', hide);
  }
  function hide() {
    if (document.visibilityState === 'hidden') stop();
  }
  function schedule() {
    timer = setTimeout(check, 30000);
  }
  async function check() {
    if (signal.aborted || document.visibilityState === 'hidden') return;
    // Match the account transport deadline even if an adapter ignores abort.
    timer = setTimeout(() => {
      stop();
      fail(new DOMException('Curriculum check timed out.', 'TimeoutError'));
    }, 20000);
    let data;
    try {
      data = await load(signal);
    } catch (error) {
      if (signal.aborted) return;
      stop();
      fail(error);
      return;
    }
    if (signal.aborted) return;
    clearTimeout(timer);
    accept(data);
    if (!signal.aborted) schedule();
  }
  document.addEventListener('visibilitychange', hide);
  if (!initial) void check();
  else if (initial.data) schedule();
  return stop;
}

// Retrying a throttled read must respect the server's retry time, even on focus.
export function classroomBackoff(error, now = Date.now()) {
  if (error?.status !== 429) return 30_000;
  return Number.isSafeInteger(error.retryAt) ? Math.max(1_000, error.retryAt - now) : 60_000;
}

// A page read begun before removal must never restore records after denial.
// Route changes may already have started a request for a different classroom.
export function cancelDeniedRead(reading, key) {
  if (reading.current?.key !== key) return;
  reading.current.controller.abort();
  reading.current = null;
}

// Poll only read-only surfaces. Responses, lesson plans, reviews and private
// study own their drafts until a confirmed user action hands control back.
export function classroomRefreshDelay({ role, classId, tab, prepare, online, view }) {
  if (!online || prepare || !view?.data || view.unavailable) return false;
  const delay = normal => view.retry ? (view.failure ? classroomBackoff(view.failure) : false) : normal;
  const { list, submission, assignment, study, queue } = view.data;
  if (!classId) {
    if (list?.pending?.length) return delay(8_000);
    return role === 'student' && list?.items?.length ? delay(20_000) : false;
  }
  if (study || assignment) return false;
  if (submission) {
    return role === 'student' && submission.role === 'learner' && !submission.draft && !submission.reviewDraft
      && submission.submission?.state === 'submitted' ? delay(8_000) : false;
  }
  if (role === 'teacher') return tab === 'review' && queue ? delay(8_000) : false;
  return role === 'student' && tab === 'assignments' ? delay(8_000) : false;
}

// One timer per successful read. A new timer is armed after the next response,
// so a slow connection cannot build up work or cancel its own pending read.
export function scheduleClassroomRefresh(delay, reload, { page = document, host = window, backoff = false } = {}) {
  if (!delay) return undefined;
  let timer;
  const earliest = backoff ? Date.now() + delay : 0;
  const dispose = () => {
    host.clearTimeout(timer);
    page.removeEventListener('visibilitychange', resume);
    host.removeEventListener('focus', resume);
  };
  const check = () => {
    if (page.visibilityState !== 'visible') return;
    dispose();
    reload();
  };
  function resume() {
    host.clearTimeout(timer);
    if (page.visibilityState === 'visible') timer = host.setTimeout(check, Math.max(250, earliest - Date.now()));
  }
  page.addEventListener('visibilitychange', resume);
  host.addEventListener('focus', resume);
  if (page.visibilityState === 'visible') timer = host.setTimeout(check, delay);
  return dispose;
}

// A successful access check must never replace work in the editor. Only a
// definitive denial clears the open view. Do not store response bodies.
export async function checkClassroomAccess(client, classId, signal) {
  try {
    await client.detail(classId, null, signal);
    return { delay: 8_000 };
  } catch (error) {
    if (signal.aborted) return {};
    if ([401, 403, 404, 409, 410].includes(error?.status)) return { denied: error };
    return { delay: classroomBackoff(error), backoff: true };
  }
}

export function watchClassroomAccess(client, classId, onDenied, schedule = scheduleClassroomRefresh, failure = null) {
  const controller = new AbortController();
  const { signal } = controller;
  let stop = schedule(failure ? classroomBackoff(failure) : 8_000, read, { backoff: Boolean(failure) });
  async function read() {
    const result = await checkClassroomAccess(client, classId, signal);
    if (signal.aborted) return;
    if (result.denied) onDenied(result.denied);
    else stop = schedule(result.delay, read, { backoff: result.backoff });
  }
  return () => { controller.abort(); stop(); };
}

// A live attachment is outside the assignment snapshot. Keep its text only
// while open and visible, and discard it on any failed authorization or read.
export function watchClassroomDocument(read, update, { page = document, host = window } = {}) {
  let pending, timer, retryAt = 0, failures = 0, stopped = false;
  const cancel = () => {
    host.clearTimeout(timer);
    pending?.abort();
    pending = null;
  };
  async function refresh() {
    if (stopped || pending || page.visibilityState !== 'visible' || host.navigator.onLine === false) return;
    if (retryAt > Date.now()) {
      update({ state: 'retrying' });
      timer = host.setTimeout(refresh, retryAt - Date.now());
      return;
    }
    const controller = new AbortController();
    pending = controller;
    try {
      const value = await read(controller.signal);
      if (controller.signal.aborted) return;
      failures = 0;
      update({ state: 'ready', value });
      timer = host.setTimeout(refresh, 8_000);
    } catch (error) {
      if (controller.signal.aborted) return;
      if ([401, 403, 404, 409, 410].includes(error?.status)) {
        stopped = true;
        update({ state: 'unavailable' });
      } else {
        // A transient failure on first open should not leave the reader
        // blank for a full polling minute. Always honor a server cooldown.
        const delay = error?.status === 429 ? classroomBackoff(error) :
          Math.min(30_000, 2000 * 2 ** Math.min(failures++, 4));
        retryAt = Date.now() + delay;
        update({ state: 'retrying' });
        timer = host.setTimeout(refresh, delay);
      }
    } finally {
      if (pending === controller) pending = null;
    }
  }
  function resume(event) {
    if (stopped) return;
    cancel();
    update({ state: host.navigator.onLine === false ? 'offline' : 'loading' });
    if (event?.type !== 'pagehide') void refresh();
  }
  const events = ['offline', 'online', 'pagehide', 'pageshow'];
  page.addEventListener('visibilitychange', resume);
  for (const event of events) host.addEventListener(event, resume);
  resume();
  return () => {
    stopped = true;
    cancel();
    page.removeEventListener('visibilitychange', resume);
    for (const event of events) host.removeEventListener(event, resume);
  };
}

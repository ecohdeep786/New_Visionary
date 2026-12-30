// The canvas samples the same clock as the transport. A Live comparison
// borrows the player and has its own time, without advancing the real step.
export function lessonClock(now = () => performance.now()) {
  let position = 0, started = null, saved = null;
  let key, comparison, replay;
  function elapsed() {
    return started === null ? position : position + Math.max(0, now() - started);
  }
  function pause() {
    position = elapsed();
    started = null;
  }
  function reset() {
    position = 0;
    if (started !== null) started = now();
  }
  function select(nextKey, temporary, revision) {
    if (key !== nextKey) {
      saved = null;
      reset();
    } else if (temporary === null && saved !== null) {
      reset();
      position = saved;
      saved = null;
    } else if (temporary !== comparison || revision !== replay) {
      if (temporary !== null && comparison === null) saved = elapsed();
      reset();
    }
    key = nextKey;
    comparison = temporary;
    replay = revision;
  }
  return { elapsed, pause, reset, select, start() { if (started === null) started = now(); } };
}

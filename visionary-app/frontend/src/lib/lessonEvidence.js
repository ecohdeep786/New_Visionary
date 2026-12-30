// Local progress only. Never put a question, transcript, audio or profile in the
// record. A server-authorized outline is required before reading a lesson.
const key = (user, workspace, node) => 'visionary.study.2.' + JSON.stringify([user, workspace, node]);
const labels = value => Array.isArray(value) ? value.filter(x => typeof x === 'string' && x.length <= 160).slice(0, 10) : [];
const cleanPose = pose => pose && ['yaw','pitch','zoom'].every(k => Number.isFinite(pose[k])) &&
  Math.abs(pose.pitch) <= 2 && pose.zoom > 0 && pose.zoom <= 5
  ? {yaw:pose.yaw, pitch:pose.pitch, zoom:pose.zoom} : undefined;
export function readLessonEvidence(user, workspace, node, storage) {
  let data;
  try {
    if (user && workspace && node) data = JSON.parse((storage ?? window.localStorage).getItem(key(user, workspace, node)));
  } catch { /* Private browsing, unavailable storage or incomplete writes. */ }
  return {
    concepts: labels(data?.concepts), difficulties: labels(data?.difficulties), helped: labels(data?.helped),
    passed: Array.isArray(data?.passed) ? data.passed.filter(n => Number.isInteger(n) && n >= 0 && n < 6) : [],
    step: Number.isInteger(data?.step) && data.step >= 0 && data.step < 6 ? data.step : 0,
    ready: data?.ready === true, pose: cleanPose(data?.pose),
    locale: ['en','hi','bn'].includes(data?.locale) ? data.locale : undefined,
    model: data?.model, version: data?.version,
  };
}

export function recordLessonEvidence(user, workspace, node, state, storage) {
  if (!user || !workspace || !node) return false;
  const { model, version, locale, step, passed, concepts, difficulties, helped, ready, pose } = state;
  try {
    (storage ?? window.localStorage).setItem(key(user, workspace, node), JSON.stringify({
      model, version, locale, step, passed, concepts, difficulties, helped, ready, pose:cleanPose(pose),
    }));
    return true;
  } catch { return false; }
}

export function checkEvidence(state, step, concept, correct, count, aid) {
  const add = (rows, item) => [...new Set([...rows, item])];
  if (!correct) return {...state, difficulties:add(state.difficulties, concept)};
  const passed = add(state.passed, step);
  const helped = aid && state.difficulties.includes(concept) ? add(state.helped, aid) : state.helped;
  return {...state, passed, concepts:add(state.concepts, concept), helped,
    ready: Array.from({length:count}, (_, i) => i).every(i => passed.includes(i))};
}

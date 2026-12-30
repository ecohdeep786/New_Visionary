// Capabilities, never phrases. Only the app resolves destinations or changes state.
export const liveAreas = [
  'home', 'learn', 'ask', 'practice', 'build', 'classes', 'connections', 'progress', 'notifications',
  'personalization', 'privacy', 'subscription', 'files', 'documents', 'notes', 'sheets', 'slides', 'calendar',
  'tasks', 'forms', 'canvas', 'messages', 'meetings', 'projects', 'profile', 'support', 'workspaces',
];
export const liveLessonActions = ['play','pause','replay','restore','move','compare','quiz','hint','assess'];
export const liveClassActions = ['due','feedback','classes','openDue','openFeedback'];
export const liveReads = ['where','choose','resume','progress','subjects', ...liveClassActions];
export const liveActivities = ['practice','build','ask','study'];
export const validText = (value, max) => typeof value === 'string' && !!value.trim() && value.length <= max;
export const onlyKeys = (value, keys) => value != null && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).every(key=>keys.includes(key));

export function validLivePlan(plan, context) {
  if (!onlyKeys(plan, ['reply','action','target']) || !validText(plan.reply,1600)) return false;
  const { action, target } = plan;
  if (action === 'navigate') return liveAreas.includes(target);
  if (action === 'topic' || action === 'practiceTopic') return validText(target,120) && !/[/:?#&\\\n]/u.test(target);
  if (action === 'compare' || action === 'move') {
    return Boolean(context.lesson) && Number.isInteger(target) && target >= 0 && target < 64;
  }
  if (target != null) return false;
  if (liveLessonActions.includes(action)) return !!context.lesson;
  if (action === 'activity') return liveActivities.includes(context.activity);
  return action === 'answer' || liveReads.includes(action);
}

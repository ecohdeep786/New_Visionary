import { liveLessonActions, liveClassActions, liveReads, validLivePlan } from './livePlan.js';
import { liveError, conversationInput, requestLivePlan } from '../services/liveConversation.js';
import { studyDestination } from './curriculumLinks.js';

const learning = async (intent,scope) => (await import('./workspaceLive.js')).executeLiveLearning(intent,scope);
const classwork = async (action,scope) => (await import('../services/studentLiveWorkspace.js')).liveClasswork(action,scope);

// Only this layer has the account, authorized data readers and navigation.
// The model never receives a URL, a profile, classwork records or an access token.
export async function runLivePlan(text, scope, {request=requestLivePlan, learn=learning, classes=classwork}={}) {
  const {signal,location,current,navigate,surface,history,spoken} = scope;
  const locale = surface?.locale || scope.locale || 'en';
  const active = ()=>!signal.aborted && current();
  if (!active()) return null;
  const input = conversationInput(text,{history,location,locale,surface});
  const fail = reason=>({text:liveError(reason,locale)});
  let plan;
  try {
    plan = await request(input,{signal,accountId:scope.accountId,workspaceId:scope.workspaceId});
  } catch {
    return active() ? fail('unavailable') : null;
  }
  if (!active()) return null;
  const source = ['local','kimi'].includes(plan?.source) ? plan.source : null;
  if (source) { plan = {...plan}; delete plan.source; }
  if (!validLivePlan(plan,input)) return fail(plan?.error);
  const {action,target,reply} = plan;
  const details = {text,signal,history,spoken};
  let result;
  let memory = reply;
  if (input.lesson && JSON.stringify(surface.getLesson()) !== JSON.stringify(input.lesson)) return fail('scene');
  if (action === 'navigate') {
    const destination = studyDestination({key:target,to:'/dashboard/'+target},location);
    if (location.pathname + location.search !== destination) navigate(destination);
    result = reply;
  } else if (liveClassActions.includes(action)) {
    result = await classes(action,scope);
    memory = 'The app handled a private '+action+' request. No records are shared here.';
  } else if (liveReads.includes(action) || action === 'topic' || action === 'practiceTopic') {
    const intent = action === 'topic' || action === 'practiceTopic'
      ? {kind:'topic',request:target,practice:action === 'practiceTopic'} : {kind:action};
    result = await learn(intent,{...scope,locale});
    memory = action === 'choose' ? 'Asked whether to resume saved learning or choose a new topic.'
      : 'The app handled '+action+'. Personal results stay in the workspace.';
  } else if (action === 'activity') {
    result = await surface?.onTurn?.(text,details);
    memory = 'The student used the current activity.';
  } else if (liveLessonActions.includes(action) || input.lesson && action === 'answer') {
    result = await surface?.onPlan?.(plan,details);
    if (action === 'assess' || action === 'quiz') memory = 'The app handled a private lesson check.';
  } else if (action === 'answer') result = reply;
  if (!active()) return null;
  return typeof result === 'string' && result.trim() ? {text:result,memory,...(source && {source})} : fail('scene');
}

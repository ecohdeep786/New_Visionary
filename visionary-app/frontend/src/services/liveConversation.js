import { liveAreas, liveActivities, validLivePlan } from '../lib/livePlan.js';

const errors = {
  daily: ['You’ve reached today’s Live reply limit. You can keep studying here.', 'आज के Live जवाबों की सीमा पूरी हो गई है। यहाँ पढ़ाई जारी रख सकते हैं।', 'আজকের Live উত্তরের সীমা পূর্ণ হয়েছে। এখানে পড়া চালিয়ে যেতে পারো।'],
  minute: ['Live needs a short break. Please try again in a minute.', 'एक मिनट बाद फिर कोशिश करें।', 'এক মিনিট পরে আবার চেষ্টা করো।'],
  account: ['I lost access to this workspace. Check your account and try again.', 'खाता जाँचें और फिर कोशिश करें।', 'অ্যাকাউন্ট দেখে আবার চেষ্টা করো।'],
  unavailable: ['I couldn’t reach Live. Try again in a moment.', 'Live से संपर्क नहीं हो पाया। थोड़ी देर बाद फिर कोशिश करें।', 'Live এখন পাওয়া যাচ্ছে না। একটু পর আবার চেষ্টা করো।'],
  scene: ['The lesson changed. Ask me again about this step.', 'पाठ बदल गया। इस चरण के बारे में फिर पूछें।', 'পাঠ বদলে গেছে। এই ধাপটি নিয়ে আবার জিজ্ঞাসা করো।'],
};
export function liveError(code, locale) {
  return (errors[code] || errors.unavailable)[locale === 'hi' ? 1 : locale === 'bn' ? 2 : 0];
}

// The client sends only explicit Live messages, public scene indices and a route
// category. A local result such as a grade or class name is never chat history.
export function conversationInput(text, { history = [], location, locale, surface }) {
  const section = location.pathname.split('/')[2] || 'home';
  const area = section === 'class' ? 'classes' : liveAreas.includes(section) ? section : 'home';
  const lesson = surface?.getLesson?.();
  const activity = surface?.contextKey?.split(/[:-]/u)[0];
  const messages = history.slice(-8).flatMap(row => {
    const user = row.from === 'You';
    const content = (user ? row.text : row.memory)?.trim().slice(0,500);
    return content ? [{role:user?'user':'assistant',content}] : [];
  });
  const input = {
    version:1, text, locale, area, history:messages,
    ...(lesson && {lesson}), ...(liveActivities.includes(activity) && {activity}),
  };
  while (messages.length && new TextEncoder().encode(JSON.stringify(input)).length > 23500) messages.shift();
  return input;
}

// Hosted workspaces use the same authenticated, CSRF-protected Guide transport
// as Ask and Build. Only explicit turns and public lesson facts leave the device.
async function hostedPlan(input,options) {
  const { planWorkspaceTurn } = await import('./studentAgent.js');
  const { area, activity, locale, history, text, lesson } = input;
  const context = {area, activity, destinations:liveAreas};
  if (lesson) {
    const {model,step,setting,checking,part} = lesson;
    context.lesson = {model,step,setting,checking,part};
    if (model !== 'reading') {
      const { lessonContent, lessonFrames } = await import('../lib/visualLesson.js');
      const content = lessonContent(model,locale);
      const frames = lessonFrames(model,content,locale);
      context.lesson.name = content.name;
      context.lesson.settings = content.settings;
      context.lesson.frame = frames[step]?.text?.slice(0,360);
    }
  }
  options.signal.throwIfAborted();
  return planWorkspaceTurn({locale,context:JSON.stringify(context),
    messages:[...history,{role:'user',content:text}]},options);
}

export async function requestLivePlan(input,{accountId,workspaceId,signal},transport=globalThis.fetch) {
  signal.throwIfAborted();
  const timeout = AbortSignal.timeout(37000);
  const active = AbortSignal.any([signal,timeout]);
  let result;
  if (import.meta.env?.PROD) {
    if (!accountId || !workspaceId) return {error:'account'};
    try {
      result = await hostedPlan(input,{accountId,workspaceId,signal:active});
    } catch (error) {
      signal.throwIfAborted();
      return {error:error?.status===429 ? (error.daily?'daily':'minute') : [401,403,409].includes(error?.status) ? 'account' : 'unavailable'};
    }
  } else {
    const response = await transport('/__visionary/live/turn',{
      method:'POST', credentials:'same-origin', cache:'no-store', redirect:'error', signal:active,
      headers:{'Content-Type':'application/json','X-Visionary-Account':accountId},
      body:JSON.stringify(input),
    });
    signal.throwIfAborted();
    result = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
    if (response.status === 429) return {error:result?.period === 'daily'?'daily':'minute'};
    if ([401,403,409].includes(response.status)) return {error:'account'};
    if (!response.ok) return {error:'unavailable'};
  }
  signal.throwIfAborted();
  if (result?.version !== 1 || !validLivePlan(result.plan,input)) return {error:'unavailable'};
  const {action,reply,target} = result.plan;
  const source = ['local','kimi'].includes(result.source) ? result.source : null;
  return {action,reply:reply.trim(),...(target != null && {target}),...(source && {source})};
}

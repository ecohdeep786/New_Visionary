import { newAskThread, startAskTurn, updateAskTurn, writeAskThread } from './askThreads.js';

export const planContext = 'Private lesson preparation. Turn the topic or revision into a classroom-ready plan. Begin a plan with a short Markdown heading naming the topic and use a list for the timed steps. Include a learning goal, a timed activity with an example, a check for understanding and an exit question. Keep it concise. Respect explicit requests for a different format.';

export const teacherText = (locale,en,hi,bn) => locale==='bn'?bn:locale==='hi'?hi:en;
export function teacherAskCopy(base,locale,planning) {
  const t = (...args) => teacherText(locale,...args);
  const labels = {
    hint:t('Explain a concept','अवधारणा समझाएँ','ধারণা বোঝান'),
    hintText:t('Give me a classroom analogy for ','समझाने के लिए एक उदाहरण दें — ','ক্লাসে বোঝাতে একটি উদাহরণ দিন — '),
    review:t('Quick quiz','छोटी प्रश्नोत्तरी','ছোট কুইজ'),
    reviewText:t('Write three quick questions with answers about ','उत्तर सहित तीन छोटे सवाल बनाएँ — ','উত্তরসহ তিনটি প্রশ্ন তৈরি করুন — '),
    idea:t('Group activity','समूह गतिविधि','দলীয় কাজ'),
    ideaText:t('Design a small group activity about ','समूह के लिए गतिविधि बनाएँ — ','দলীয় কাজ তৈরি করুন — '),
    ...(planning && {
      ask:t('Lesson plan','पाठ योजना','পাঠ পরিকল্পনা'),
      welcome:t('What are you teaching?','आप क्या पढ़ा रहे हैं?','কী পড়াচ্ছেন?'),
      placeholder:t('Topic, class and time available','विषय, कक्षा और समय','বিষয়, শ্রেণি ও সময়'),
      new:t('New plan','नई योजना','নতুন পরিকল্পনা'),
    }),
  };
  return key => labels[key] ?? base(key);
}

// Reuse the teacher's Ask history. Only the opaque thread id travels in a URL.
export function saveLiveLesson(scope,request,reply,storage) {
  const turn = startAskTurn(newAskThread('plan=1'),request);
  if (!turn) return null;
  const thread = updateAskTurn(turn.thread,'complete',reply);
  return writeAskThread(scope,thread,storage).issue ? null : thread.id;
}

const pages = ['home','prepare','classes','learners','insights','library','growth','ask','build','calendar',
  'tasks','notes','documents','sheets','slides','forms','messages','meetings','projects','files','learn','practice','progress','settings','profile',
  'support','subscription','notifications','privacy','personalization','workspaces','connections','canvas'];
const routes = new Map(pages.map(page => [page,'/dashboard/'+page]));
routes.set('review','/dashboard/classes?view=review');
routes.set('classCalendar','/dashboard/classes?view=calendar');

export function teacherContext(location) {
  const section=location.pathname.split('/')[2];
  const area=section==='class'?'classes':routes.has(section)?section:'home';
  return {area,destinations:[...routes.keys()]};
}
export function teacherAction(event) {
  const plan=event?.plan;
  if (event?.version!==1 || typeof plan?.reply!=='string' || !plan.reply.trim() || plan.reply.length>1600) return null;
  if (plan.action==='navigate' && routes.has(plan.target)) return {...plan,to:routes.get(plan.target)};
  return ['answer','lesson','overview'].includes(plan.action) && plan.target==null ? plan : null;
}

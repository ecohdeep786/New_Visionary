import { askTitle, readAskThread, newAskThread, startAskTurn, updateAskTurn, writeAskThread } from './askThreads.js';

export const planContext = 'Private lesson preparation. Turn the topic or revision into a classroom-ready plan. Begin a plan with a short Markdown heading naming the topic and use a list for the timed steps. Include a learning goal, a timed activity with an example, a check for understanding and an exit question. Keep it concise. Respect explicit requests for a different format.';

export const teacherText = (locale,en,hi,bn) => locale==='bn'?bn:locale==='hi'?hi:en;
export function teacherAskCopy(base,locale,planning) {
  const t = (...args) => teacherText(locale,...args);
  const labels = {
    localHistory:t('Lesson plans sync privately. Other chats stay on this device.','पाठ योजनाएँ निजी रूप से सिंक होती हैं। दूसरी चैट इसी डिवाइस पर रहती हैं।','পাঠ পরিকল্পনা ব্যক্তিগতভাবে সিঙ্ক হয়। অন্যান্য চ্যাট এই ডিভাইসে থাকে।'),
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

// Prepare reopens the selected answer under the current account, without
// putting lesson text or a class identifier in navigation state or URLs.
export function planDraft(scope,params,storage) {
  const thread=readAskThread(scope,params.get('planDraft'),storage);
  if (thread?.lesson!=='plan=1' || String(thread.updatedAt)!==params.get('at')) return null;
  const index=Number(params.get('reply'));
  const answer=Number.isSafeInteger(index) && thread.messages[index];
  if (answer?.role!=='assistant' || answer.status!=='complete' || !answer.content.trim()) return null;
  const lines=answer.content.trim().split(/\r?\n/);
  const heading=lines[0].match(/^#{1,4}\s+(.{1,180})$/u);
  if (heading && lines.length>1) lines.shift();
  // The lesson editor stores plain text. Unwrap Markdown section labels
  // without touching formulae or code inside the activity.
  const instructions=lines.map(line=>line.replace(/^(\s*(?:[-*] |\d+\. )?)\*\*([^*]+:)\*\*/u,'$1$2')).join('\n').trim();
  return {title:heading?.[1] || askTitle(thread),instructions};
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
  if (event?.version!==1) return null;
  if (plan?.action==='overview' && plan.target==null &&
      Object.keys(plan).every(key=>['action','target','reply'].includes(key))) return {action:'overview'};
  if (typeof plan?.reply!=='string' || !plan.reply.trim() || plan.reply.length>1600) return null;
  if (plan.action==='navigate' && routes.has(plan.target)) return {...plan,to:routes.get(plan.target)};
  return ['answer','lesson'].includes(plan.action) && plan.target==null ? plan : null;
}

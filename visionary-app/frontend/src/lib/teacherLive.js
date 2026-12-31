import { conversationInput, liveError } from '../services/liveConversation.js';
import { planWorkspaceTurn } from '../services/studentAgent.js';
import { saveLiveLesson, teacherAction, teacherContext, teacherText } from './teacherTools.js';

async function overview(scope) {
  const {accountId,workspaceId,locale,signal,current,currentAccount}=scope;
  const {classroomClient}=await import('../services/classroomClient.js');
  if (!current()) return null;
  const client=classroomClient({personId:accountId,workspaceId,role:'teacher'},current,currentAccount);
  try {
    const {totals}=await client.insights(null,signal);
    if (!current()) return null;
    const count=new Intl.NumberFormat(locale);
    const classes=count.format(totals.classes);
    const pending=count.format(totals.pendingReviews);
    const queue=totals.pendingReviews===0?'No submissions are waiting for review.':
      totals.pendingReviews===1?'One submission is waiting for review.':`${pending} submissions are waiting for review.`;
    return teacherText(locale,`You have ${classes} ${totals.classes===1?'class':'classes'}. ${queue}`,
      `कक्षाएँ · ${classes}। समीक्षा बाकी · ${pending}।`,`ক্লাস · ${classes}। পর্যালোচনা বাকি · ${pending}।`);
  } catch (error) {
    if (!current()) return null;
    if (error?.status===404) return teacherText(locale,
      'Class records require teacher approval. You can still prepare a private lesson.',
      'कक्षा के रिकॉर्ड के लिए शिक्षक की स्वीकृति ज़रूरी है। आप निजी पाठ तैयार कर सकते हैं।',
      'ক্লাসের তথ্য দেখতে শিক্ষক অনুমোদন প্রয়োজন। আপনি ব্যক্তিগত পাঠ তৈরি করতে পারেন।');
    return liveError('unavailable',locale);
  }
}

export async function runTeacherLive(text,scope) {
  const {locale,location,history,accountId,workspaceId,signal,current,navigate}=scope;
  if (!current()) return null;
  const input=conversationInput(text,{history,location,locale});
  let event;
  try {
    event=await planWorkspaceTurn({locale,context:JSON.stringify(teacherContext(location)),
      messages:[...input.history,{role:'user',content:text}]},{accountId,workspaceId,signal});
  } catch (error) {
    const reason=error?.status===429?(error.daily?'daily':'minute'):[401,403,409].includes(error?.status)?'account':'unavailable';
    return current()?{text:liveError(reason,locale)}:null;
  }
  if (!current()) return null;
  const action=teacherAction(event);
  if (!action) return {text:liveError('unavailable',locale)};
  const source=event.source==='kimi'?'kimi':null;
  if (action.action==='overview') {
    // Private results are displayed locally, never copied into model history.
    const result=await overview(scope);
    return current()?{text:result,source}:null;
  }
  if (action.action==='navigate') navigate(action.to);
  if (action.action==='lesson') {
    const id=saveLiveLesson({accountId,workspaceId},text,action.reply);
    if (id) navigate('/dashboard/ask?plan=1&thread='+id);
    else return {text:teacherText(locale,'Couldn’t save on this device.','इस डिवाइस पर सहेजा नहीं गया।','এই ডিভাইসে সংরক্ষণ করা যায়নি।')+' '+action.reply,source};
  }
  return {text:action.reply,memory:action.reply,source};
}

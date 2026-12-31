import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { lessonChanges, scopeKey } from '@/lib/askThreads';
import { teacherText } from '@/lib/teacherTools';
import { syncLessons } from '@/services/teacherLessonHistory';

const History = createContext({state:'local',version:0});
export const useTeacherHistory=()=>useContext(History);

export function TeacherHistoryProvider({accountId,workspaceId,children}) {
  const [state,setState]=useState('loading');
  const [version,refresh]=useState(0);
  const retry=useRef(null);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const scope={accountId,workspaceId};
    const prefix=scopeKey(scope);
    let timer,running=false,queued=false,read=true;
    const changed=()=>refresh(previous=>previous+1);
    async function run() {
      if (signal.aborted || running) return;
      running=true;
      queued=false;
      const pull=read;
      read=false;
      let result='saved';
      try {
        const sync=()=>syncLessons(scope,signal,pull,changed);
        if (navigator.locks) await navigator.locks.request('lesson-history:'+prefix,{signal},sync);
        else await sync();
      } catch (error) {
        if (pull) read=true;
        result=error.status===409?'conflict':'error';
      } finally {
        running=false;
        if (!signal.aborted) {
          if (queued) schedule();
          else setState(result);
        }
      }
    }
    function schedule() {
      setState('saving');
      queued=true;
      clearTimeout(timer);
      timer=setTimeout(run,850);
    }
    function reload() { read=true; schedule(); }
    function storage(event) { if (event.key?.startsWith(prefix)) changed(); }
    retry.current=reload;
    lessonChanges.addEventListener(prefix,schedule);
    window.addEventListener('online',reload);
    window.addEventListener('storage',storage);
    void run();
    return ()=>{
      clearTimeout(timer);
      controller.abort();
      lessonChanges.removeEventListener(prefix,schedule);
      window.removeEventListener('online',reload);
      window.removeEventListener('storage',storage);
    };
  },[accountId,workspaceId]);
  return <History.Provider value={{state,version,retry:()=>retry.current?.()}}>{children}</History.Provider>;
}

export function LessonSyncStatus({locale,quiet=false}) {
  const {state,retry}=useTeacherHistory();
  const t=(...args)=>teacherText(locale,...args);
  const problem=state==='error'||state==='conflict';
  if (quiet && !problem) return null;
  const copy={
    loading:t('Opening plans…','योजनाएँ खोल रहे हैं…','পরিকল্পনা খুলছে…'),
    saving:t('Saving plans…','योजनाएँ सहेज रहे हैं…','পরিকল্পনা সংরক্ষণ হচ্ছে…'),
    saved:t('Lesson plans synced','पाठ योजनाएँ सिंक हो गईं','পাঠ পরিকল্পনা সিঙ্ক হয়েছে'),
    local:t('On this device','इस डिवाइस पर','এই ডিভাইসে'),
    error:t('Some plans couldn’t sync.','कुछ योजनाएँ सिंक नहीं हुईं।','কিছু পরিকল্পনা সিঙ্ক হয়নি।'),
    conflict:t('A plan changed elsewhere. Your edits are on this device.','एक योजना कहीं और बदली। आपके बदलाव इस डिवाइस पर हैं।','অন্যত্র একটি পরিকল্পনা বদলেছে। আপনার পরিবর্তন এই ডিভাইসে আছে।'),
  };
  return <span className="ts-sync" role="status">{copy[state]}{problem && <> <button type="button" onClick={retry}>
    {t('Retry','फिर कोशिश करें','আবার চেষ্টা করুন')}</button></>}</span>;
}

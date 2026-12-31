import {useCallback,useEffect,useRef,useState} from 'react';
import {classroomScreens} from '../services/classScreens.js';

const emptyMedia={streams:new Map(),outgoing:0};
export function useClassStudio(client,classId,area,enabled) {
  const [record,setRecord]=useState(null);
  const [media,setMedia]=useState(emptyMedia);
  const [issue,setIssue]=useState('');
  const [screenIssue,setScreenIssue]=useState('');
  const [busy,setBusy]=useState(false);
  const current=useRef(null);
  const section=useRef(area);
  section.current=area;
  useEffect(()=>{
    setRecord(null);setMedia(emptyMedia);setIssue('');setScreenIssue('');setBusy(false);
    if (!enabled || !client.studio) return;
    // A reload rotates the device id. Only the last confirmed tab may
    // replace its own lease without a separate takeover gesture.
    const device=crypto.randomUUID();
    const key='visionary.class.tab.'+classId;
    let previous;
    try {previous=sessionStorage.getItem(key);} catch { /* Private storage may be unavailable. */ }
    const controller=new AbortController();
    const {signal}=controller;
    let timer,expiry,chain=Promise.resolve(),held=false,stopped=false;
    function release() {
      clearTimeout(expiry);
      if (held) void client.studio(classId,{action:'leave',device}).catch(()=>{});
      held=false;
      screens.reset();
    }
    function schedule(delay) {
      clearTimeout(timer);
      if (!signal.aborted && !stopped) timer=setTimeout(()=>send({action:'pulse'}).catch(()=>{}),delay);
    }
    function send(command) {
      if (signal.aborted) return Promise.reject(Error());
      clearTimeout(timer);
      const call=async()=>{
        signal.throwIfAborted();
        try {
          const result=await client.studio(classId,{device,area:section.current,visible:!document.hidden,...command},signal);
          signal.throwIfAborted();
          if (result.elsewhere) {
            clearTimeout(expiry);held=false;screens.reset();setRecord({classId,elsewhere:true});
            schedule(10500);
            return null;
          }
          if (!held) {
            setIssue('');
            try { sessionStorage.setItem(key,device); } catch { /* A refresh can still take over manually. */ }
          }
          held=true;stopped=false;
          if (result.file) {schedule(1000);return result;}
          setRecord(result);
          screens.update(result);
          clearTimeout(expiry);
          expiry=setTimeout(()=>{held=false;screens.reset();setRecord(null);setIssue('Class disconnected. Reconnect to continue.');},23000);
          if (!result.session) setScreenIssue('');
          if (command.action!=='pulse') setIssue('');
          schedule(result.session?2500:7500);
          return result;
        } catch(error) {
          if (!signal.aborted) {
            if ([401,403,404].includes(error.status)) {
              screens.reset();held=false;stopped=true;setRecord(null);
              setIssue('Class access changed. Reopen the class.');
            } else {
              if (command.action!=='pulse' || !held) setIssue(error.status===409?'The class changed. Check the selection and try again.':'Could not update the classroom. Try again.');
              schedule(error.status===429?30000:5500);
            }
          }
          throw error;
        }
      };
      const task=chain.then(call,call);
      chain=task.catch(()=>{});
      return task;
    }
    const screens=classroomScreens(send,setMedia,setScreenIssue);
    current.current={classId,send,screens};
    const start=()=>{if (!stopped) void send({action:'pulse'}).catch(()=>{});};
    const hide=()=>{clearTimeout(timer);release();};
    const reconnect=()=>{if (held || !document.hidden) start();};
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',reconnect);
    window.addEventListener('online',start);
    document.addEventListener('visibilitychange',reconnect);
    timer=setTimeout(()=>send({action:'pulse',previous}).catch(()=>{}),50);
    return ()=>{
      current.current=null;
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',reconnect);
      window.removeEventListener('online',start);
      document.removeEventListener('visibilitychange',reconnect);
      clearTimeout(timer);
      controller.abort();
      screens.destroy();
      release();
    };
  },[client,classId,enabled]);
  const act=useCallback(async command=>{
    const room=current.current;
    if (!room || room.classId!==classId) return;
    setBusy(true);
    try {return await room.send(command);}
    catch {return null;}
    finally {if (current.current===room) setBusy(false);}
  },[classId]);
  const data=record?.classId===classId && enabled?record:null;
  return {data,media:data?media:emptyMedia,issue,busy,act,setIssue,
    screenIssue:data?.session?screenIssue:'',dismissScreenIssue:()=>setScreenIssue(''),
    present:ids=>{setScreenIssue('');return current.current?.screens.present(ids);},
    stop:()=>current.current?.screens.stop()};
}

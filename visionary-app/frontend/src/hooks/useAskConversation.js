import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStudentLive } from '@/components/student/StudentLive';
import { ASK_LIMIT, startAskTurn, updateAskTurn, writeAskThread } from '@/lib/askThreads';
import { streamAsk } from '@/services/studentAgent';

export function useAskConversation({initial, accountId, workspaceId, locale, context, onStarted, onSend, t}) {
  const scope = useMemo(()=>({accountId,workspaceId}),[accountId,workspaceId]);
  const [thread,setThread] = useState(initial);
  const [issue,setIssue] = useState('');
  const current = useRef(initial);
  const pending = useRef(null);
  const timer = useRef(null);
  const dirty = useRef(false);
  const mounted = useRef(false);
  const started = useRef(false);

  // The account pull or another tab can deliver the same lesson after
  // mount. Never replace unsaved typing, a failed save or an active turn.
  useEffect(()=>{
    const previous=current.current;
    if (initial.lesson!=='plan=1' || previous.lesson!==initial.lesson || previous.id!==initial.id ||
        initial.revision<=previous.revision || dirty.current || pending.current) return;
    current.current=initial;
    setThread(initial);
  },[initial]);

  const save = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = null;
    if (!dirty.current) return true;
    const result = writeAskThread(scope,current.current);
    if (!result.issue) {
      current.current = {...current.current,revision:result.revision};
      dirty.current = false;
    }
    if (mounted.current) setIssue(result.issue || '');
    return !result.issue;
  },[scope]);

  const commit = useCallback((next, immediate = false) => {
    current.current = next;
    dirty.current = true;
    if (mounted.current) setThread(next);
    if (immediate) save();
    else if (!timer.current) timer.current = setTimeout(save,300);
  },[save]);

  const stop = useCallback(() => {
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    job.controller.abort();
    commit(updateAskTurn(current.current,'stopped',job.content),true);
  },[commit]);

  useEffect(()=>{
    mounted.current = true;
    const flush = () => { if (timer.current) save(); };
    window.addEventListener('pagehide',flush);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide',flush);
      stop();
      flush();
    };
  },[save,stop]);

  function markActive() {
    if (started.current) return;
    started.current = true;
    onStarted();
  }

  function edit(value) {
    if (value.length > ASK_LIMIT) return;
    commit({...current.current,draft:value,updatedAt:Date.now()});
  }

  async function submit(text, {signal,spoken=false,retry=false}={}) {
    if (signal?.aborted || pending.current || !mounted.current) return '';
    if (text.length>ASK_LIMIT) return t('limit');
    const turn = startAskTurn(current.current,text,retry,spoken);
    if (!turn) return '';
    const job = {controller:new AbortController(),content:''};
    pending.current = job;
    const cancel = () => { if (pending.current === job) stop(); };
    signal?.addEventListener('abort',cancel,{once:true});
    onSend();
    commit(turn.thread,true);
    markActive();
    try {
      const final = await streamAsk({messages:turn.request,locale,...(context && {context})},{
        accountId,workspaceId,signal:job.controller.signal,
        onDelta: chunk => {
          if (pending.current!==job || !mounted.current) return;
          job.content += chunk;
          commit(updateAskTurn(current.current,'streaming',job.content));
        },
      });
      if (pending.current!==job || !mounted.current) return '';
      if (!final?.trim()) throw new Error(t('failed'));
      commit(updateAskTurn(current.current,'complete',final),true);
      return final;
    } catch (error) {
      if (pending.current!==job || !mounted.current) return '';
      if (error?.name==='AbortError') { stop(); return ''; }
      const message = error?.message || t('failed');
      commit(updateAskTurn(current.current,'failed',job.content,message),true);
      return message;
    } finally {
      signal?.removeEventListener('abort',cancel);
      if (pending.current===job) pending.current=null;
    }
  }

  const live = useStudentLive({
    contextKey:'ask:'+thread.id,locale,direct:true,
    onInterrupt:stop,
    onTurn:async (text,details)=>({text:await submit(text,details)}),
  });
  function interrupt() {
    if (live.open) live.interrupt();
    stop();
  }
  function send() {
    const text = current.current.draft.trim();
    if (!text || pending.current) return;
    if (live.open) void live.send(text);
    else void submit(text);
  }
  function retry() {
    interrupt();
    void submit('',{retry:true}).then(text=>{
      if (live.open && mounted.current && text) live.speak(text);
    });
  }
  return {thread,issue,edit,send,stop:interrupt,retry,save,
    busy:thread.messages.at(-1)?.status==='streaming'};
}

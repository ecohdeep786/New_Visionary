import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpRight, BookOpen, Box, ChevronRight, History, Lightbulb, ListChecks, MessageSquare, PencilLine, Plus, Square, Trash2 } from 'lucide-react';
import GuideMark from '@/components/dashboard/GuideMark';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { SearchField } from '@/components/ui/WorkspaceFeedback';
import { useAskConversation } from '@/hooks/useAskConversation';
import { LessonSyncStatus, useTeacherHistory } from '@/hooks/useTeacherHistory';
import { ASK_LIMIT, askHistory, askTitle, completeTurns, deleteAskThread, newAskThread, readAskThread } from '@/lib/askThreads';
import { saveAskHandoff } from '@/lib/askHandoff';
import { teacherAskCopy, planContext, teacherText } from '@/lib/teacherTools';
import { askCopy } from '@/lib/askCopy';
import AskAnswer, { CopyText } from './AskAnswer';
import '@/styles/student-ask.css';

function chatLink(id,lesson) {
  const query=new URLSearchParams(lesson || '');
  query.set('thread',id);
  return '/dashboard/ask?'+query;
}

function ChatHistory({scope,locale,t,active,busy,flush,onNew,drafts}) {
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState('');
  const {version}=useTeacherHistory();
  const [list,setList]=useState({rows:[]});
  useEffect(()=>{ if (open) setList(askHistory(scope)); },[version,open,scope]);
  const [remove,setRemove]=useState(null);
  const [failed,setFailed]=useState(false);
  function change(show) {
    if (show) {
      flush?.();
      setList(askHistory(scope));
      setSearch('');
      setRemove(null);
      setFailed(false);
    }
    setOpen(show);
  }
  const query=search.trim().toLocaleLowerCase(locale);
  const shown=query?list.rows.filter(row=>row.title.toLocaleLowerCase(locale).includes(query)):list.rows;
  function confirm() {
    if (!deleteAskThread(scope,remove)) { setFailed(true); return; }
    setFailed(false);
    if (remove.id===active) { setOpen(false); onNew(); }
    setRemove(null);
    setList(askHistory(scope));
  }
  return <Dialog open={open} onOpenChange={change}>
    <DialogTrigger asChild><button className="sa-quiet" type="button" title={t('history')} aria-label={t('history')}>
      <History size={18} aria-hidden="true"/><span>{t('history')}</span>
    </button></DialogTrigger>
    <DialogContent className="sa-history" lang={locale}>
      <DialogHeader>
        <DialogTitle>{t('chats')}</DialogTitle>
        <DialogDescription>{t('localHistory')}</DialogDescription>
      </DialogHeader>
      {list.rows.length>0 && <SearchField label={t('search')} value={search} onValueChange={setSearch} clearLabel={t('clear')}/>}
      {list.issue && <p role="alert">{t('cannotRead')}</p>}
      {failed && <p role="alert">{t('deleteFailed')}</p>}
      <ul className="sa-history-items">
        {!shown.length && <li className="sa-history-empty">{t(query?'noMatches':'noChats')}</li>}
        {shown.map(row=><li key={row.id} data-current={active===row.id||undefined}>
          {remove?.id===row.id ? <div className="sa-confirm">
            <strong>{row.lesson==='plan=1'?teacherText(locale,'Delete this private plan from your account?','खाते से यह निजी योजना हटाएँ?','অ্যাকাউন্ট থেকে এই ব্যক্তিগত পরিকল্পনা মুছবেন?'):t('confirm')}</strong>
            <button type="button" onClick={()=>setRemove(null)}>{t('cancel')}</button>
            <button type="button" onClick={confirm}>{t('remove')}</button>
          </div> : <>
            <Link to={chatLink(row.id,row.lesson)} onClick={()=>change(false)} aria-current={active===row.id?'page':undefined}>
              <MessageSquare size={17} aria-hidden="true"/>
              <span><strong dir="auto">{row.title}</strong>
                <small>{row.draft?t('draft')+' · ':''}{new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short'}).format(row.updatedAt)}</small>
              </span>
            </Link>
            <button type="button" disabled={busy && active===row.id} aria-label={t('remove')+' — '+row.title} title={t('remove')} onClick={()=>setRemove(row)}><Trash2 size={16} aria-hidden="true"/></button>
          </>}
        </li>)}
      </ul>
      <div className="sa-history-footer">
        <Link to="/dashboard/ask?history=1"><History size={16} aria-hidden="true"/>{t('old')}</Link>
        <Link to={drafts}><PencilLine size={16} aria-hidden="true"/>{t('drafts')}</Link>
      </div>
    </DialogContent>
  </Dialog>;
}

function Chat({initial,scope,locale,t,lesson,source,missing,onStarted,onNew,drafts,planning}) {
  const navigate=useNavigate();
  const input=useRef(null);
  const restoreFocus=useRef(false);
  const scroll=useRef(null);
  const transcript=useRef(null);
  const pinned=useRef(true);
  const [away,setAway]=useState(false);
  const [notice,setNotice]=useState('');
  const onSend=useCallback(()=>{
    restoreFocus.current=Boolean(input.current && document.activeElement===input.current);
    pinned.current=true;
    setAway(false);
    setNotice('');
  },[]);
  const {thread,issue,edit,send,stop,retry,save,busy}=useAskConversation({
    ...scope,initial,locale,context:source==='plan=1'?planContext:lesson?.context,t,onStarted,onSend,
  });
  const {draft,messages}=thread;
  const empty=messages.length===0;
  const jump=useCallback(()=>{
    const pane=scroll.current;
    if (pane) pane.scrollTop=pane.scrollHeight;
  },[]);
  function scrollChanged() {
    const pane=scroll.current;
    pinned.current=pane.scrollHeight-pane.clientHeight-pane.scrollTop<80;
    setAway(!pinned.current);
  }
  useLayoutEffect(()=>{
    const field=input.current;
    if (!field) return;
    field.style.height='auto';
    field.style.height=Math.min(176,field.scrollHeight)+'px';
    if (restoreFocus.current) {
      field.focus({preventScroll:true});
      restoreFocus.current=false;
    }
  },[draft,empty,busy]);
  useLayoutEffect(()=>{if (pinned.current && !empty) jump();},[empty,jump,messages,draft]);
  useEffect(()=>{
    if (!scroll.current || !transcript.current || typeof ResizeObserver==='undefined') return;
    const watcher=new ResizeObserver(()=>{if (pinned.current && !empty) jump();});
    watcher.observe(transcript.current);
    watcher.observe(scroll.current);
    return ()=>watcher.disconnect();
  },[empty,jump]);

  function build() {
    const key=saveAskHandoff({...scope,threadId:thread.id,locale,title:askTitle(thread),
      subject:lesson?.subject,nodeKey:lesson?.nodeKey,messages:completeTurns(messages)});
    if (!key) { setNotice(t('handoff'));return; }
    navigate('/dashboard/build?ask='+encodeURIComponent(key));
  }
  function startPrompt(key) {
    edit(t(key+'Text'));
    input.current?.focus();
  }
  const last=messages.at(-1);
  const status=busy?t(last?.content?'writing':'working'):last?.status==='stopped'?t('stopped'):
    last?.status==='complete'?t('ready'):'';
  const composer=<div className="sa-compose-area">
    {away && !empty && <button className="sa-jump" type="button" aria-label={t('latest')} title={t('latest')}
      onClick={()=>{pinned.current=true;setAway(false);jump();}}><ArrowDown size={18} aria-hidden="true"/></button>}
    <form className="sa-compose" onSubmit={event=>{event.preventDefault();send();}}>
      <textarea ref={input} rows={1} aria-label={t(empty?'placeholder':'follow')} placeholder={t(empty?'placeholder':'follow')}
        dir="auto" value={draft} maxLength={ASK_LIMIT} enterKeyHint="send"
        onChange={event=>edit(event.currentTarget.value)}
        onKeyDown={event=>{
          if (event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!busy) send();
          }
        }}/>
      {busy ? <button className="sa-submit" type="button" onClick={()=>{stop();input.current?.focus();}} title={t('stop')} aria-label={t('stop')}>
        <Square size={15} fill="currentColor" aria-hidden="true"/>
      </button> : <button className="sa-submit" type="submit" disabled={!draft.trim()} title={t('send')} aria-label={t('send')}>
        <ArrowUp size={21} strokeWidth={2.2} aria-hidden="true"/>
      </button>}
    </form>
    {draft.length>ASK_LIMIT-500 && <small className="sa-count" role="status">{draft.length.toLocaleString(locale)} / {ASK_LIMIT.toLocaleString(locale)}</small>}
    {issue && <p className="sa-warning" role="alert">{t(issue)} {issue==='storage' && <button type="button" onClick={save}>{t('retry')}</button>}</p>}
    {planning && !issue && !busy && !empty && <LessonSyncStatus locale={locale}/>}
    {notice && <p className="sa-warning" role="alert">{notice}</p>}
  </div>;

  return <section className="student-ask" lang={locale} data-empty={empty} aria-label={t('ask')}>
    <header className="sa-head">
      <h1 dir="auto">{empty?t('ask'):askTitle(thread)}</h1>
      <ChatHistory {...{scope,locale,t,busy,onNew,drafts}} active={thread.id} flush={save}/>
      <button className="sa-quiet" type="button" onClick={onNew} aria-label={t('new')} title={t('new')}>
        <Plus size={19} aria-hidden="true"/><span>{t('new')}</span>
      </button>
    </header>
    {(lesson || missing) && <div className="sa-lesson">
      <Link to={lesson?.to || '/dashboard/learn'} title={t('learn')}>
        <BookOpen size={16} aria-hidden="true"/><span dir="auto">{lesson?.title || t('lessonMissing')}</span>
        <ChevronRight size={15} aria-hidden="true"/>
      </Link>
      {lesson?.model && <Link to={'/dashboard/ask?'+source+'&interactive=1'}><Box size={16} aria-hidden="true"/>{t('model')}</Link>}
    </div>}
    <div className="sa-pane" ref={scroll} onScroll={scrollChanged} tabIndex={empty?undefined:0} aria-label={t('chats')}>
      {empty ? <div className="sa-start">
        <GuideMark size={52}/>
        <h2>{t('welcome')}</h2>
        {planning && <p className="sa-plan-note">{teacherText(locale,'Only you can see your lesson plans.','अपनी पाठ योजनाएँ केवल आप देख सकते हैं।','শুধু আপনিই আপনার পাঠ পরিকল্পনা দেখতে পারেন।')}
          <LessonSyncStatus locale={locale} quiet/></p>}
        {composer}
        <div className="sa-prompts">
          {[[Lightbulb,'hint'],[ListChecks,'review'],[Box,'idea']].map(([Icon,key])=>
            <button key={key} type="button" onClick={()=>startPrompt(key)} disabled={Boolean(draft.trim())}>
              <Icon size={16} aria-hidden="true"/>{t(key)}
            </button>)}
        </div>
      </div> : <div className="sa-turns" role="log" aria-live="off" ref={transcript}>
        {messages.map((message,index)=>message.role==='user'?
          <article key={index} className="sa-message sa-user" aria-label={t('you')}><p dir="auto">{message.content}</p></article>:
          <article key={index} className="sa-message sa-answer" aria-label={t('vision')}>
            {message.content ? <AskAnswer content={message.content} t={t}/> :
              message.status==='streaming' && <div className="sa-thinking"><GuideMark size={25}/>{t('working')}</div>}
            {message.status==='stopped' && <p className="sa-muted">{t('stopped')}</p>}
            {message.status==='failed' && <p className="sa-warning" role="alert">{message.error || t('failed')}</p>}
            {message.status!=='streaming' && <div className="sa-actions">
              {message.content && <CopyText value={message.content} t={t}/>}
              {planning && !busy && !issue && message.status==='complete' && <button type="button" onClick={()=>{
                if (save()) navigate('/dashboard/prepare?planDraft='+thread.id+'&at='+thread.updatedAt+'&reply='+index);
              }}><PencilLine size={16} aria-hidden="true"/>{teacherText(locale,'Use in Prepare','पाठ में उपयोग करें','পাঠ তৈরিতে ব্যবহার করুন')}</button>}
              {index===messages.length-1 && (message.status==='complete' ?
                <button type="button" onClick={build}><Box size={16} aria-hidden="true"/>{t('build')}<ArrowUpRight size={14} aria-hidden="true"/></button> :
                <button type="button" onClick={retry}>{t('retry')}</button>)}
            </div>}
          </article>)}
      </div>}
    </div>
    <span className="sr-only" role="status">{status}</span>
    {!empty && <div className="sa-bottom">{composer}</div>}
  </section>;
}

export default function StudentAsk({accountId,workspaceId,locale='en',lesson,source='',missing=false,teacher=false,prepare=false,starter=''}) {
  const [params]=useSearchParams();
  const navigate=useNavigate();
  const scope=useMemo(()=>({accountId,workspaceId}),[accountId,workspaceId]);
  const planning = teacher && source==='plan=1';
  const t=useMemo(()=>teacher ? teacherAskCopy(askCopy(locale),locale,planning) : askCopy(locale),[locale,teacher,planning]);
  const [fresh,setFresh]=useState(()=>({...newAskThread(source),draft:starter}));
  const id=params.get('thread');
  useEffect(()=>{ if (id===fresh.id) setFresh(newAskThread(source)); },[id,fresh.id,source]);
  const {state,version}=useTeacherHistory();
  const initial=useMemo(()=>id===null?(readAskThread(scope,fresh.id) ?? fresh):readAskThread(scope,id),[id,fresh,scope,version]);
  function onNew() {
    setFresh(newAskThread(planning ? source : ''));
    navigate(prepare ? '/dashboard/prepare' : planning ? '/dashboard/ask?plan=1' : '/dashboard/ask');
  }
  const drafts=teacher ? '/dashboard/ask?drafts=1' : '/dashboard/ask?'+(source?source+'&':'')+'drafts=1';
  if (teacher && !initial && state==='loading') return <section className="student-ask"><LessonSyncStatus locale={locale}/></section>;
  if (!initial || (prepare && initial.lesson!=='plan=1')) return <section className="student-ask" lang={locale}>
    <header className="sa-head"><h1>{t('ask')}</h1><ChatHistory {...{scope,locale,t,onNew,drafts}}/></header>
    <div className="sa-start"><p>{t('missing')}</p><button type="button" className="sa-quiet" onClick={onNew}>{t('new')}</button></div>
  </section>;
  return <Chat key={initial.id} {...{initial,scope,locale,t,lesson,source,missing,onNew,drafts,planning}}
    onStarted={()=>{
      if (id!==null) return;
      if (readAskThread(scope,initial.id)) {
        navigate(prepare ? '/dashboard/prepare?thread='+initial.id : chatLink(initial.id,source),{replace:true,preventScrollReset:true});
      }
    }}/>;
}

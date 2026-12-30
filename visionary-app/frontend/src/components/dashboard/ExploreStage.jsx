import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, NotebookPen, Bookmark, Captions, ChevronLeft, ChevronRight, Maximize, Mic, Minimize, PanelRight,
  Paperclip, Pause, Play, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { lessonCopy, lessonGuidance, lessonQuestions } from '@/lib/visualLesson';
import { questionDictation, readLessonHelp } from '@/lib/lessonQuestion';
import { lessonClips } from '@/lib/lessonClips';
import { lessonClock } from '@/lib/lessonPlayback';
import { useLessonLive, useLivePlace } from '@/hooks/useLessonLive';
import { useStudentLive, LessonLiveControl, LessonLiveInput } from '@/components/student/StudentLive';
import LessonCanvas from './LessonCanvas';
import LessonApplication from './LessonApplication';
import LessonTalk from './LessonTalk';
import './explore-stage.css';

function Tool({name,icon:Icon,solid,children,...props}) {
  return <button type="button" title={name} aria-label={name} {...props}>
    <Icon aria-hidden="true" size={20} strokeWidth={1.85} fill={solid?'currentColor':'none'}/>
    {children}
  </button>;
}

function Question({locale,onAsk,pause,reading,guidance,suspended,step,conversation}) {
  const t=lessonCopy(locale);
  const hintId=useId();
  const [focused,focus]=useState(false);
  const [text,change]=useState('');
  const [attach,include]=useState(false);
  const [listening,listen]=useState(false);
  const [failure,fail]=useState(false);
  const showHint=focused && !failure && !text && !listening && guidance;
  const warning=locale==='hi'?'इस डिवाइस पर आवाज़ से लिखना उपलब्ध नहीं है। माइक्रोफ़ोन की अनुमति जाँचें या अपना सवाल लिखें।'
    :locale==='bn'?'এই ডিভাইসে মুখে বলে লেখা যাচ্ছে না। মাইক্রোফোনের অনুমতি দেখো অথবা প্রশ্ন লেখো।'
    :'On-device dictation is unavailable. Check microphone access or type your question.';
  const speech=useRef(null), field=useRef(null);
  useLayoutEffect(()=>{ speech.current?.cancel(); },[suspended,step]);
  useLayoutEffect(()=>{
    const controller=questionDictation({locale,listen,fail,change,environment:window});
    // Disposal intentionally silences the previous recognizer's callbacks.
    // Reset its UI on a language switch without clearing the draft.
    listen(false);
    fail(false);
    speech.current=controller;
    const hide=()=>{if(document.hidden) controller.cancel();};
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',controller.cancel);
    return ()=>{
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',controller.cancel);
      speech.current=null;
      controller.dispose();
    };
  },[locale]);
  function dictate() {
    pause();
    speech.current?.toggle();
    field.current.focus();
  }
  if (conversation) return <LessonLiveInput/>;
  return <form className="lesson-question" onSubmit={e=>{
    e.preventDefault();
    if(!listening) onAsk(text.trim() || (attach?t('How does this work?'):''),attach);
  }}>
    {!reading && <Tool name={t('Attach this reading')} icon={Paperclip} aria-pressed={attach}
      onClick={()=>{include(!attach);field.current.focus();}}/>}
    <input ref={field} value={text} onChange={e=>{fail(false);change(e.target.value);}} maxLength={3500}
      onFocus={()=>{pause();focus(true);}} onBlur={()=>focus(false)} onKeyDown={e=>{
        if(e.key==='Escape') {speech.current?.cancel();focus(false);}
      }}
      aria-describedby={showHint||failure?hintId:undefined} aria-label={t('Draft a question')}
      placeholder={t(listening?'Listening…':failure?'Type your question here':'Draft a question')}/>
    <Tool icon={Mic} name={t(listening?'Stop':'Dictate question')} aria-pressed={listening} disabled={suspended} onClick={dictate}/>
    <Tool icon={NotebookPen} name={t('Open question draft')} type="submit" disabled={listening}/>
    {showHint && <span id={hintId} className="lesson-guidance">
      <strong>{t('From this lesson')}</strong>{guidance}
    </span>}
    <span role="status" id={failure?hintId:undefined} className={failure&&focused?'lesson-guidance':'sr-only'}>
      {failure?warning:listening?t('Listening…'):''}
    </span>
  </form>;
}

function narration(lines, locale, finish, cue, onStart) {
  return readLessonHelp({
    speech: window.speechSynthesis, Utterance: window.SpeechSynthesisUtterance, lines, locale, finish, cue, onStart,
    playClips: import.meta.env.DEV ? lessonClips(window, locale) : null,
  });
}

function SpokenHelp({ lines, locale, t }) {
  const [status, setStatus] = useState('idle');
  const cancel = useRef(null);
  function stop() {
    cancel.current?.();
    setStatus('idle');
  }
  useEffect(() => {
    function hide() { if (document.hidden) stop(); }
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      cancel.current?.();
    };
  }, []);
  function read() {
    setStatus('reading');
    cancel.current = narration(lines, locale, ok => setStatus(ok ? 'idle' : 'failed'));
  }
  const active = status === 'reading';
  return <>
    <button type="button" className="lesson-speak" onClick={active ? stop : read}>
      {active ? <VolumeX size={18} aria-hidden="true"/> : <Volume2 size={18} aria-hidden="true"/>}
      {t(active ? 'Stop reading' : 'Read aloud')}
    </button>
    {status === 'failed' && <p role="status">{t('Audio unavailable. The explanation is shown above.')}</p>}
  </>;
}

function LessonHelp({ content, frames, frame, locale, t, practice, voice }) {
  const [selected, select] = useState(0);
  const options = lessonQuestions(content, frames, frame);
  const current = options[selected];
  return <div className="lesson-help">
    <strong>{t('From this lesson')}</strong>
    <div role="group" aria-label={t('From this lesson')}>
      {options.map(({ prompt }, index) =>
        <button key={prompt} type="button" aria-pressed={selected === index}
          onClick={() => select(index)}>{t(prompt)}</button>)}
    </div>
    <div role="status" aria-atomic="true">
      {current.lines.map((line, i) => <p key={i}>{line}</p>)}
    </div>
    <div className="lesson-help-actions">
      {voice?.open && !voice.textOnly ? <button type="button" className="lesson-speak" disabled={!voice.active}
        onClick={()=>voice.speaking ? voice.interrupt() : voice.speak(current.lines.join(' '))}>
        {voice.speaking?<VolumeX size={18} aria-hidden="true"/>:<Volume2 size={18} aria-hidden="true"/>}
        {t(voice.speaking?'Stop reading':'Read aloud')}
      </button> : <SpokenHelp key={locale + selected} lines={current.lines} locale={locale} t={t}/>}
      {selected === 3 && <button type="button" onClick={practice}>{t('Try a question')}</button>}
    </div>
  </div>;
}

function Transcript({frames,step,select,t,caption}) {
  const scroll=useRef(null);
  useEffect(()=>{
    const area=scroll.current, active=area.querySelector('.lesson-caption, [aria-current]');
    const still=area.closest('[data-motion="reduced"]') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    area.scrollTo({top:active.offsetTop-area.clientHeight*.145,behavior:still?'instant':'smooth'});
  },[step,caption]);
  return <div className="lesson-transcript" ref={scroll} role="group" aria-label={t('Transcript')}>
    {frames.map((frame,index)=><Fragment key={index}>
      {step===index && caption && caption!==frame.text && <p className="lesson-caption" role="status">{caption}</p>}
      <button type="button" aria-current={step===index?'step':undefined} onClick={()=>select(index)}>{frame.text}</button>
    </Fragment>)}
  </div>;
}

function usePlayback({playing,play,step,frame,advance,locale,narrate,mute,progress,comparison,replay,voiceBusy}) {
  const [silent,failed]=useState(false);
  useEffect(()=>{
    if(!silent) return;
    const id=setTimeout(()=>failed(false),4200);
    return ()=>clearTimeout(id);
  },[silent]);
  const [clock]=useState(()=>lessonClock());
  const cue=useRef({});
  useLayoutEffect(()=>{cue.current={};},[locale,step]);
  const next=useRef(advance), speaking=useRef(voiceBusy);
  useLayoutEffect(()=>{next.current=advance;speaking.current=voiceBusy;});
  const duration=Math.max(10000,frame.text.length*89+2400);
  useLayoutEffect(()=>{
    clock.select(locale+':'+step,comparison,replay);
    if(progress.current) progress.current.value=clock.elapsed()/duration;
  });
  useLayoutEffect(()=>{
    if(!playing) return;
    if(clock.elapsed()>=duration) {
      clock.reset();
      if(comparison===null) cue.current={};
    }
    let cancel,done=!narrate,alive=true;
    function fallback() {
      if(!alive) return;
      done=true;failed(true);mute(false);
    }
    if(narrate) {
      failed(false);
      cancel=narration([frame.text],locale,ok=>{
        if(!alive) return;
        clock.start();
        if(ok) done=true;
        else fallback();
      },cue.current,()=>{if(alive) clock.start();});
    } else clock.start();
    const id=setInterval(()=>{
      const elapsed=clock.elapsed();
      const waiting=speaking.current || !done;
      if(progress.current) progress.current.value=Math.min(waiting ? .98 : 1,elapsed/duration);
      if(elapsed>=duration && !waiting) {
        clock.pause();
        clearInterval(id);
        next.current();
      }
    },100);
    const hide=()=>{if(document.hidden) {clock.pause();play(false);}};
    document.addEventListener('visibilitychange',hide);
    return ()=>{
      alive=false;
      clock.pause();
      document.removeEventListener('visibilitychange',hide);
      clearInterval(id);
      cancel?.();
    };
  },[step,frame.text,playing,narrate,locale,play,mute,progress,clock,duration,comparison,replay]);
  return {silent,clock,cue};
}

export default function ExploreStage({model,content,frames,locale,state,step,number=1,onState,title,heading,subject,lessonScope,
  teacher=false,onBack,savePlace,placeStatus,onAsk,source,tools,practice,practiceComplete=false,completion,live,returnToPractice}) {
  const t=lessonCopy(locale), frame=frames[step];
  const last=step===frames.length-1, reading=model==='reading', checking=Boolean(state.check);
  const transcript=Boolean(state.transcript);
  const [playing,play]=useState(false);
  const personalLesson=Boolean(lessonScope && !teacher && !live);
  const stage=useRef(null), progress=useRef(null);
  const motionAllowed=()=>!stage.current?.closest('[data-motion="reduced"]') &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lesson=useLessonLive({model,content,frames,locale,step,checking,lessonScope,enabled:personalLesson,play,onState,motionAllowed});
  const voice=useStudentLive(lesson.handlers);
  const hasLive=personalLesson && voice.available;
  const inSession=hasLive && voice.open;
  useLivePlace(inSession ? lessonScope : null,model,locale,step);
  const [dismissed,dismiss]=useState(null);
  const liveCaption=inSession && voice.turn!==dismissed ? voice.caption : '';
  const demo=inSession && !checking && lesson.scene!==null;
  const setting=demo ? lesson.scene : frame.setting;
  const visibleFrame=demo ? frames[setting+1] : frame;
  const [placeHelpOpen, showPlaceHelp] = useState(true);
  const [showPlace,setShowPlace]=useState(false);
  useEffect(()=>{
    if(!showPlace) return;
    const timer=setTimeout(()=>setShowPlace(false),4200);
    return ()=>clearTimeout(timer);
  },[showPlace,placeStatus?.text]);
  const [annotations,annotate]=useState({});
  const words=useMemo(()=>content.nodes?.map((text,k)=>annotations[k]?.trim() || text),[content.nodes,annotations]);
  const startPlaying=useRef(!live && !teacher && !inSession && !checking && !state.frame && !state.setting);
  useEffect(()=>{
    if(startPlaying.current && motionAllowed()) play(true);
  },[]);
  const personalModel=!teacher && !live && !reading;
  const [talk, setTalk]=useState(false);
  const talkButton=useRef(null);
  const talking=!hasLive && talk && !checking && !live && !reading && !transcript;
  function closeTalk() {
    setTalk(false);
    requestAnimationFrame(()=>talkButton.current?.focus({preventScroll:true}));
  }
  const [cc,captions]=useState(personalModel), [narrate,speak]=useState(false);
  const [liveNarration,setLiveNarration]=useState(true);
  const showsCaption=inSession ? voice.captions : cc;
  const readsStep=inSession ? liveNarration && !voice.requireText : narrate;
  const [full,expand]=useState(false), [index,showIndex]=useState(false), [explain,showExplanation]=useState(false);
  const canContinue=Boolean(!returnToPractice && (last || checking) && completion);
  useLayoutEffect(()=>{
    if(!canContinue || teacher || live) return;
    const area=stage.current, next=area.querySelector('.lesson-actions > .lesson-next');
    if(!next) return;
    // Keep focus on the learner's control. Scroll only the player, and only
    // as far as necessary when a new action would be outside its viewport.
    function reveal() {
      const clipped=next.getBoundingClientRect().bottom+8-area.getBoundingClientRect().bottom;
      if(clipped>0) area.scrollTop+=Math.ceil(clipped);
    }
    reveal();
    const resize=new ResizeObserver(reveal);
    resize.observe(area);
    resize.observe(next.parentElement);
    return ()=>resize.disconnect();
  },[canContinue,teacher,live,checking,locale,model]);
  const explanation=useRef(null), check=useRef(null), explainButton=useRef(null);
  const choices=useRef(null), steps=useRef(null);
  useEffect(()=>{
    // Playback, a teacher or a pin can advance a lesson without focus moving.
    // Scroll only the strips whose selected control has gone out of sight.
    const groups=[steps.current, !transcript && choices.current].filter(Boolean);
    if(!groups.length) return;
    const align=()=>{
      for(const group of groups) {
        const button=group.querySelector('[aria-current="step"],[aria-pressed="true"]');
        if(!button) continue;
        const strip=group.getBoundingClientRect(), item=button.getBoundingClientRect();
        if(group.scrollWidth>group.clientWidth && (item.left<strip.left || item.right>strip.right))
          group.scrollLeft+=(item.left+item.right-strip.left-strip.right)/2;
        if(group.scrollHeight>group.clientHeight && (item.top<strip.top || item.bottom>strip.bottom))
          group.scrollTop+=(item.top+item.bottom-strip.top-strip.bottom)/2;
      }
    };
    align();
    const resize=new ResizeObserver(align);
    for(const group of groups) resize.observe(group);
    return ()=>resize.disconnect();
  },[step,setting,transcript,checking,locale,index]);
  useEffect(()=>{
    if(explain) explanation.current?.focus({preventScroll:true});
    if(checking) check.current?.focus({preventScroll:true});
  },[explain,checking]);
  const pause=()=>{
    if(inSession) voice.interrupt();
    play(false);
  };
  const following=live?.following;
  const running=playing && !following && !checking && !explain && !index && !talking;
  useEffect(()=>{
    if(following) {
      play(false);
      showExplanation(false);
      showIndex(false);
    }
  },[following,step]);
  const move=(n,auto=false)=>{
    if(!auto) pause();
    showIndex(false); showExplanation(false);
    if(n<0 || n>=frames.length) {pause();return;}
    if(inSession) {dismiss(voice.turn);lesson.clear();}
    onState({frame:String(n),setting:String(frames[n].setting),check:undefined});
  };
  // Live owns speech and the next step. The visual clock may stop a demo,
  // but it can never answer an understanding check or advance the lesson.
  const preparing=inSession && voice.phase==='processing';
  const voiceBusy=inSession && (voice.speaking || (preparing && voice.turn?.from==='Visionary'));
  const {silent:failed,clock,cue}=usePlayback({playing:running && !preparing,play,step,frame:visibleFrame,
    advance:()=>inSession?play(false):move(step+1,true), comparison:demo ? setting : null,replay:lesson.replay,
    locale,narrate:narrate && !inSession,mute:speak,progress,voiceBusy});
  const showPause=running || voiceBusy;
  const resuming=personalLesson && !showPause && (demo || (inSession && Boolean(voice.turn)) ||
    (!last && (state.frame!==undefined || clock.elapsed()>0)));
  const stepMarker=t('Step {n} of {total}').replace('{n}',step+1).replace('{total}',frames.length);
  const resumeLabel=t('Resume step {n}').replace('{n}',step+1);
  const playLabel=showPause ? t('Pause') : resuming ? resumeLabel : t('Play');
  const greeted=useRef(false);
  const resetLesson=lesson.clear;
  useEffect(()=>{
    if(!inSession) {greeted.current=false;setLiveNarration(true);return;}
    play(false);
    showIndex(false);showExplanation(false);
    return ()=>{play(false);resetLesson();};
  },[inSession,resetLesson]);
  useEffect(()=>{
    if(!inSession || greeted.current) return;
    if(voice.turn || ['hearing','processing','speaking'].includes(voice.phase)) {
      greeted.current=true;
      return;
    }
    if(voice.phase!=='listening' || !voice.active) return;
    greeted.current=true;
    if(!checking && motionAllowed()) play(true);
    void voice.speak(lesson.begin(),undefined,cue.current);
  },[inSession,voice,lesson,checking,cue]);
  function resumeStep(read) {
    voice.interrupt();
    dismiss(voice.turn);
    const prompt=lesson.begin();
    play(true);
    if(read) void voice.speak(prompt,undefined,cue.current);
  }
  function toggle() {
    if(following) return;
    showExplanation(false); showIndex(false);
    if(showPause) pause();
    else if(inSession) resumeStep(readsStep);
    else {
      if(last) move(0);
      play(true);
    }
  }
  useEffect(()=>{
    const sync=()=>expand(document.fullscreenElement===stage.current);
    document.addEventListener('fullscreenchange',sync);
    return ()=>document.removeEventListener('fullscreenchange',sync);
  },[]);
  async function fullscreen() {
    if(document.fullscreenElement===stage.current) await document.exitFullscreen();
    else if(full) expand(false);
    else {
      try {await stage.current.requestFullscreen();}
      catch {expand(true);}
    }
  }
  function closeHelp() {
    showExplanation(false);
    explainButton.current?.focus();
  }
  function tab(show) {
    setTalk(false);
    if(checking && inSession) {pause();dismiss(voice.turn);}
    showExplanation(false); showIndex(false);
    onState({transcript:show?'1':undefined,check:undefined});
  }
  function practiceMode(enable) {
    setTalk(false);
    if(inSession) dismiss(voice.turn);
    pause(); showExplanation(false); showIndex(false);
    onState({check:enable?'1':undefined,setting:String(frame.setting),frame:String(step)});
  }
  const readout=content.results[setting];
  const caption=talking ? '' : liveCaption || ((showsCaption || failed) ? visibleFrame.text : '');
  const captionHasResult=caption.includes(readout);
  return <article ref={stage} className="lesson-stage" lang={locale} data-full={full || undefined}
    data-check={checking || undefined} data-teacher={teacher || undefined} data-live={live?.mode} onKeyDown={event=>{
      if(talking && event.key==='Escape') {
        event.preventDefault();event.stopPropagation();closeTalk();return;
      }
      if(event.target.closest('input,textarea,select,.sl-panel,.lesson-caption') || event.altKey || event.metaKey || event.ctrlKey) return;
      if(event.key==='Escape' && (index || explain || (full && !document.fullscreenElement))) {
        event.preventDefault(); event.stopPropagation();
        if(index) showIndex(false); else if(explain) closeHelp(); else expand(false);
      }
      if(checking || event.defaultPrevented) return;
      if(event.key==='ArrowLeft' || event.key==='ArrowRight') {
        event.preventDefault(); event.stopPropagation();
        move(step+(event.key==='ArrowLeft'?-1:1));
      }
      if(!talking && event.key===' ' && !event.target.closest('button,a')) {event.preventDefault();toggle();}
    }}>
    <header className="lesson-head">
      <div className="lesson-title">
        <Tool icon={teacher||live?X:ChevronLeft} name={live?.closeLabel || t(teacher?'Close':returnToPractice?'Return to practice':'Back')} onClick={onBack}/>
        <div><span title={title}>{personalLesson && <b className="lesson-marker">{stepMarker}{demo && ' · '+t('Compare')}</b>}
          {live?.label}{subject}{subject && title!==content.name?'  /  ':''}{title!==content.name?title:''}</span>
          <h1 ref={heading} tabIndex={-1} title={content.name}>{content.name}</h1></div>
      </div>
      <div className="lesson-tabs" role="group" aria-label={content.name}>
        <button type="button" aria-pressed={!transcript && !checking} onClick={()=>tab(false)}>{t(reading?'3D topic map':'3D / Video')}</button>
        <button type="button" aria-pressed={transcript && !checking} onClick={()=>tab(true)}>{t('Transcript')}</button>
      </div>
      <div className="lesson-options">
        {placeStatus?.help && <Tool name={placeStatus.text} icon={Bookmark} aria-expanded={placeHelpOpen}
          onClick={() => showPlaceHelp(open => !open)} />}
        {savePlace && <Tool name={placeStatus?.text || t('Save my place')} icon={Bookmark}
          className="lesson-bookmark" data-marked={placeStatus?.role==='status' || undefined}
          solid={placeStatus?.role==='status'} onClick={event=>{
            setShowPlace(true);
            if(placeStatus?.role!=='status') savePlace(event);
          }}/>}
        <select aria-label={t('Example language')} value={locale} onChange={event=>{pause();onState({teach:event.target.value});}}>
          <option value="en" lang="en">EN</option><option value="hi" lang="hi">हिं</option><option value="bn" lang="bn">বাং</option>
        </select>
        <Tool name={t('Full screen')} aria-pressed={full} icon={full?Minimize:Maximize} onClick={fullscreen}/>
      </div>
    </header>
    {placeStatus?.help ? placeHelpOpen && <div className="lesson-alert w-[min(94%,28rem)] max-h-[65%] overflow-auto">{placeStatus.help}</div>
      : placeStatus && <span role={placeStatus.role} className={placeStatus.role==='alert' || showPlace?'lesson-alert':'sr-only'}>{placeStatus.text}</span>}
    {checking ? <section className="lesson-check" tabIndex={-1} ref={check} aria-label={t('Check your understanding')}>
      {practice}
      {liveCaption && <p className="lesson-caption" role="status">{liveCaption}</p>}
      <button type="button" className="lesson-return" onClick={()=>practiceMode(false)}><ChevronLeft size={17}/>{t('Go back to the example')}</button>
    </section> : <>
      <div className="lesson-body">
        <div className="lesson-display" hidden={transcript}>
          <LessonCanvas key={model} model={model} step={step} clock={personalLesson ? clock : undefined}
            label={content.name+' · '+content.settings[setting]+' · '+readout}
            pose={live?.pose} onCamera={live?.onCamera}
            temporary={demo} replay={inSession ? lesson.replay : undefined} onPart={hasLive ? lesson.onPart : undefined}
            linkedParts={content.linkedParts?content.settings:undefined} onSelect={n=>move(n+1)} words={words}
            setting={setting} locale={locale} onPause={pause} playing={running && !preparing && !transcript}/>
          {caption && !transcript && <p className="lesson-caption" tabIndex={liveCaption ? 0 : undefined}
            aria-live={liveCaption || captionHasResult?'polite':undefined}>{caption}</p>}
          {reading && <label className="lesson-map-label">
            <input aria-label={t('Label this point')+' · '+content.settings[setting]} maxLength={36} value={annotations[setting]??''}
              placeholder={content.nodes[setting]} onFocus={pause} onChange={e=>annotate({...annotations,[setting]:e.target.value})}/>
            <small>{t('Only in this view')}</small>
          </label>}
          <div className="lesson-reading">
            <div role="group" aria-label={content.input} ref={choices}>
              {content.settings.map((value,n)=><button type="button" key={value} aria-pressed={setting===n}
                onClick={()=>move(n+1)}>{value}</button>)}
            </div>
            {!captionHasResult && <output aria-live="polite">{readout}</output>}
          </div>
        </div>
        {transcript && <Transcript frames={frames} step={demo ? setting+1 : step} t={t} select={move} caption={liveCaption}/>}
        <nav ref={steps} className="lesson-index" aria-label={t('Lesson steps')} data-expanded={index || undefined}>
          <Tool icon={PanelRight} name={t('Lesson steps')} onClick={()=>{pause();showIndex(!index);}} aria-expanded={index}/>
          {frames.map(({name},n)=><button type="button" key={n} title={name} aria-label={(number?number+'.':'')+(n+1)+' '+name}
            aria-current={n===step?'step':undefined} onClick={()=>move(n)}>
            <span>{number && number+'.'}{n+1}</span>{index && <span>{name}</span>}
          </button>)}
        </nav>
        {explain && <aside ref={explanation} tabIndex={-1} className="lesson-explanation" aria-label={t('Re-explain')}>
          <header><h2>{t('Re-explain')}</h2>
            <Tool icon={X} name={t('Close')} onClick={closeHelp}/></header>
          {personalModel ? <>
            <LessonHelp key={model + step} content={content} frames={frames} frame={frame}
              locale={locale} t={t} practice={()=>practiceMode(true)} voice={hasLive ? voice : null}/>
            <LessonApplication key={model} model={model} locale={locale}/>
          </> : <p>{lessonGuidance(frames,frame)}</p>}
          <div className="lesson-compare">{content.settings.map((value,n)=>
            <button key={value} type="button" aria-pressed={setting===n} onClick={()=>move(n+1)}>
              <strong>{value}</strong><span>{content.results[n]}</span></button>)}</div>
          {!personalModel && <p>{reading?content.why:content.hint}</p>}
        </aside>}
      </div>
      {talking ? <LessonTalk key={model + locale} {...{model, content, frames, step, locale, teacher, move, onAsk}}
        close={closeTalk} practice={()=>practiceMode(true)} /> : <div className="lesson-playback">
        <progress max="1" ref={progress} aria-label={stepMarker+' · '+visibleFrame.name}/>
        {failed && <span className="lesson-voice-failure" role="status">{t('Voice unavailable. Follow the transcript.')}</span>}
        <div>
          <Tool icon={Captions} name={t('Captions')} aria-pressed={showsCaption} disabled={inSession && voice.requireText}
            onClick={()=>{if(inSession) voice.setCaptions(!showsCaption);else captions(!cc);}}/>
          <Tool icon={ChevronLeft} name={t('Previous step')} disabled={step===0} onClick={()=>move(step-1)}/>
          {following ? live.followControl :
            <Tool icon={showPause?Pause:last && !inSession?RotateCcw:Play} solid={showPause || !last || inSession}
              name={playLabel} onClick={toggle} className={resuming?'lesson-resume':undefined}>
              {resuming && <span>{resumeLabel}</span>}
            </Tool>}
          <Tool icon={ChevronRight} name={t('Next step')} disabled={last} onClick={()=>move(step+1)}/>
          {!following && <Tool icon={readsStep?Volume2:VolumeX} name={t('Narration')} aria-pressed={readsStep}
            disabled={inSession && (!voice.active || voice.textOnly)}
            onClick={()=>{
              if(!readsStep) {showExplanation(false);showIndex(false);}
              if(inSession) {
                setLiveNarration(!readsStep);
                if(readsStep) pause();
                else resumeStep(true);
              } else {
                speak(!narrate);
                if(!narrate) play(true);
              }
            }}/>}
        </div>
      </div>}
    </>}
    <footer className="lesson-actions" hidden={talking} data-practice-next={personalModel && last && !checking && !practiceComplete || undefined}>
      {hasLive ? <LessonLiveControl locale={locale}/> : !checking && !reading && !live && !transcript &&
        <button type="button" ref={talkButton} onClick={()=>{
          pause();showIndex(false);showExplanation(false);setTalk(true);
        }}><AudioLines size={18} aria-hidden="true"/>{t('Talk')}</button>}
      {!checking && <button type="button" aria-pressed={explain} ref={explainButton}
        onClick={()=>{pause();showIndex(false);showExplanation(!explain);}}>{t('Re-explain')}</button>}
      {returnToPractice || (!checking && <button type="button" className="lesson-practice" onClick={()=>practiceMode(true)}>{t(teacher?'Ask the class':'Practice')}</button>)}
      {tools}
      {reading && source && <a href={source} target="_blank" rel="noopener noreferrer" onClick={pause}>{t('Open source')}</a>}
      {!returnToPractice && (last || checking) && completion}
      {onAsk && <Question locale={locale} conversation={inSession} onAsk={onAsk} pause={pause} reading={reading} suspended={talking || inSession} step={step}
        guidance={!checking && !explain && lessonGuidance(frames,frame)}/>}
    </footer>
  </article>;
}

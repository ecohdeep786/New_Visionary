import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUp, Bookmark, Check, ChevronLeft, Lightbulb, Pause, Play, RotateCcw, Square, Volume2, VolumeX } from 'lucide-react';
import LessonCanvas from '@/components/dashboard/LessonCanvas';
import { examplePath, exampleParams } from '@/lib/curriculumLinks';
import { lessonCopy, lessonContent, lessonFrames, lessonPosition } from '@/lib/visualLesson';
import { readLessonHelp } from '@/lib/lessonQuestion';
import { lessonClips } from '@/lib/lessonClips';
import { readLessonEvidence, checkEvidence, recordLessonEvidence } from '@/lib/lessonEvidence';
import { lessonCheckpoints, lessonIntent, assessExplanation } from '@/lib/guidedLesson';
import { sceneExplanation, partExplanation } from '@/lib/studyDialogue';
import { studyTutor } from '@/services/studyTutor';
import { useStudentLive } from './StudentLive';
import { useStudyMemory } from './StudyMemory';
import { useTopicFinder } from './TopicFinder';
import '@/components/dashboard/explore-stage.css';
import './guided-study.css';

function begin(scope, model, version) {
  const saved = readLessonEvidence(...scope);
  if (saved.model === model && saved.version === version) return saved;
  return {...readLessonEvidence(), model, version};
}

export default function GuidedStudy({model, outline, locale:profileLocale, heading, accountId, workspaceId, savePlace, placeStatus, ask=false}) {
  const {node, trail, selection, release} = outline;
  const subject = trail[0].title;
  const [params, setParams] = useSearchParams();
  const state = exampleParams(params);
  const review = params.get('review') === 'practice';
  const version = release?.manifestDigest ?? release?.id ?? release?.version ?? node.id;
  const scope = useMemo(() => [accountId, workspaceId, node.id], [accountId, workspaceId, node.id]);
  const [evidence, setEvidence] = useState(() => begin(scope, model, version));
  const [stored, setStored] = useState(true);
  const locale = state.teach ?? evidence.locale ?? profileLocale;
  const t = lessonCopy(locale);
  const content = useMemo(() => lessonContent(model, locale), [model,locale]);
  const frames = useMemo(() => lessonFrames(model, content, locale), [model,content,locale]);
  const plan = useMemo(() => lessonCheckpoints(model,content,frames,locale), [model,content,frames,locale]);
  const step = state.frame != null || state.setting != null ? lessonPosition(frames,state) : plan[evidence.step] ? evidence.step : 0;
  const item = plan[step];
  const passed = evidence.passed.includes(step);
  const firstMissing = plan.findIndex((_,i) => !evidence.passed.includes(i));
  const ready = firstMissing < 0;
  const session = useStudyMemory();
  const id = JSON.stringify([version,node.id,model]);
  const history = session?.get(id);
  const [messages, setMessages] = useState(history?.messages ?? []);
  const [scene, setScene] = useState(history?.step === step ? history.scene : null);
  const [part, setPart] = useState(history?.step === step ? history.part : null);
  const [pose, setPose] = useState(evidence.pose);
  const [text, setText] = useState(ask ? history?.draft ?? '' : '');
  const [pendingQuestion, setPendingQuestion] = useState('');
  const [sendError, setSendError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [replay, setReplay] = useState(0);
  const [silent, setSilent] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [caption, setCaption] = useState('');
  const [doubt, setDoubt] = useState(history?.step === step && history.doubt);
  const [tries, setTries] = useState(0);
  const [aid, setAid] = useState('');
  const speech = useRef(null), task = useRef(null), provider = useRef(null), input = useRef(null);
  const activeView = scene ?? item.setting;
  const transcript = unavailable || state.transcript;
  const finder = useTopicFinder({accountId, workspaceId, locale, saved:{nodeId:node.id, title:node.title, trail}});
  const options = {...state, frame:String(step), setting:String(item.setting), teach:locale, check:undefined};
  const path = area => examplePath(area,node.id,options);
  const back = '/dashboard/learn?'+new URLSearchParams({node:node.id});
  const last = ask ? messages.findLast(m => m.step === step && m.locale === locale) : messages.at(-1);
  const current = last?.step === step && last.locale === locale && last.result !== 'resume' ? last : null;
  const earlier = messages.filter(m => m !== current && m.result !== 'resume');
  const answering = ask && (busy || current);
  const demo = useRef(null);
  const focus = useRef(null);
  useEffect(() => {
    const tutor = studyTutor({model,content,frames,locale,teacher:false});
    provider.current = tutor;
    void tutor.prepare();
    return () => tutor.dispose();
  }, [model,locale,content,frames]);
  useEffect(() => {
    session?.set(id, {messages,step,scene,part,doubt,draft:ask ? text : session.get(id)?.draft});
  }, [session,id,messages,step,scene,part,doubt,text,ask]);
  useEffect(() => {
    const save = () => setStored(recordLessonEvidence(...scope, {...evidence, pose, step:review ? evidence.step : step, locale}));
    // Do not block dragging on a synchronous storage write for each pixel.
    const timeout = setTimeout(save, 140);
    window.addEventListener('pagehide',save);
    return () => { clearTimeout(timeout); window.removeEventListener('pagehide',save); save(); };
  }, [scope,evidence,step,locale,pose,review]);
  function stopMedia() {
    speech.current?.();
    speech.current = null;
    setCaption('');
    setPlaying(false);
  }
  function cancel() {
    stopMedia();
    if (task.current && ask) setText(draft => draft || pendingQuestion);
    task.current?.abort();
    task.current = null;
    setPendingQuestion('');
    setBusy(false);
  }
  const live = useStudentLive({contextKey:'study:'+node.id, locale, onInterrupt:cancel, onTurn:(value,{signal}) => respond(value,signal)});
  function pause() { cancel(); live.interrupt(); }
  useEffect(() => {
    if (live.active) cancel();
  }, [live.active]);
  useLayoutEffect(() => {
    const hide = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange',hide);
    return () => { document.removeEventListener('visibilitychange',hide); task.current?.abort(); speech.current?.(); };
  }, []);
  function update(changes) {
    const next = new URLSearchParams(params);
    for (const [key,value] of Object.entries(changes)) {
      if (value == null) next.delete(key);
      else next.set(key,value);
    }
    setParams(next,{replace:true, preventScrollReset:true});
  }
  // Use the recorded reading for this exact frame where one exists. A
  // custom question or a different language still uses local synthesis.
  function reading(n) {
    if (model === 'plates' && locale === 'en') {
      if (n === 0) return frames[1].text;
      if (n === 1) return content.note;
      if (n === plan.length-1) return content.why;
    }
    return frames[n].text;
  }
  function narrate(words, animate=false) {
    stopMedia();
    setAudioError(false);
    if (animate) { setPlaying(true); setReplay(n=>n+1); }
    if (live.active) { live.speak(words); return; }
    if (silent) return;
    setCaption(words);
    speech.current = readLessonHelp({
      speech:window.speechSynthesis, Utterance:window.SpeechSynthesisUtterance,
      lines:[words], locale, playClips:import.meta.env.DEV ? lessonClips(window,locale) : null,
      finish:ok=>{ setAudioError(!ok); setCaption(''); speech.current = null; },
    });
  }
  function move(n, read=true) {
    if (!plan[n]) return;
    pause();
    setScene(null); setPart(null); setDoubt(false); setTries(0); setAid(''); setSendError(false);
    if (!ask) setText('');
    update({frame:String(n), setting:String(plan[n].setting), check:null});
    if (read) { speechEnabled.current=true; narrate(reading(n),true); }
    requestAnimationFrame(()=>focus.current?.focus({preventScroll:true}));
  }
  function add(value, reply, result) {
    setMessages(old => [...old.slice(-19), {value, reply, result, step, locale}]);
    return reply;
  }
  function record(correct) {
    const next = checkEvidence(evidence,step,item.concept,correct,plan.length,aid);
    setEvidence(next);
    setStored(recordLessonEvidence(...scope,{...next, pose, locale, step:review ? evidence.step : step}));
    return next;
  }
  function mark(value) {
    const verdict = assessExplanation(item,value);
    if (verdict === 'correct') {
      const next = record(true);
      setScene(null); setPart(null); setDoubt(false);
      const feedback = locale === 'hi' ? 'सही। ' : locale === 'bn' ? 'ঠিক। ' : 'That’s right. ';
      const detail = item.why || (locale==='en' && model==='plates'
        ? ['The field points in the direction a positive charge would move.', 'Only the gap changes in this experiment.',
          content.why, '18 divided by 3 is 6 pF.', 'The reading goes from C/3 back to C.'][step]
        : content.why);
      return add(value,feedback+detail+(next.ready && locale==='en' ? ' You’re ready to practise this topic.' : ''),'correct');
    }
    record(false);
    setTries(n=>n+1); setAid(item.hint);
    const prefix = locale !== 'en' ? '' : verdict === 'incomplete' ? 'Tell me what you expect and why. ' :
      tries ? 'Which part is unclear? Let’s take it one piece at a time. ' : 'Let’s take a closer look. ';
    return add(value,prefix+(tries && locale==='en' ? item.explain : item.hint),'retry');
  }
  function resume() {
    setDoubt(false); setPart(null); setScene(null);
    return reading(step);
  }
  async function respond(value, signal, choice=false) {
    signal.throwIfAborted();
    stopMedia();
    if (choice) return mark(value);
    if (/^(?:please )?(?:i (?:want|would like) to learn|teach me (?!this|that|again)|let['’]s (?:learn|study)|start a lesson on|learn about|मुझे सिखाओ|শিখতে চাই)/i.test(value)) {
      const reply = await finder.find(value, signal);
      signal.throwIfAborted();
      return add(value,reply,'help');
    }
    const intent = lessonIntent(value,activeView,content.settings.length);
    if (intent.kind === 'pause') return add(value,'Take your time. I’ll wait here.','help');
    if (intent.kind === 'resume') return add(value,resume(),'resume');
    if (intent.kind === 'replay') {
      setReplay(n=>n+1); setPlaying(true);
      return add(value,scene == null ? reading(step) : frames[scene+1].text,'help');
    }
    if (intent.kind === 'next') {
      if (passed && !ready && !ask) {
        const next = plan[step+1] && !evidence.passed.includes(step+1) ? step+1 : firstMissing;
        // The Live transport speaks the returned reply once.
        setScene(null); setDoubt(false); setPart(null); setTries(0); setAid('');
        setPlaying(true); setReplay(n=>n+1);
        update({frame:String(next), setting:String(plan[next].setting)});
        return reading(next);
      }
      return add(value,ready ? 'You can open Practice when you’re ready.' : item.question,'help');
    }
    const answer = assessExplanation(item,value);
    if ((!ask && !passed && intent.kind === 'answer') || (answer === 'correct' && !value.endsWith('?'))) return mark(value);
    if (intent.kind === 'change' && !/area|material|voltage.*plate|force.*trolley/i.test(value)) {
      const next = intent.setting;
      setScene(next); setPart(null); setDoubt(true); setReplay(n=>n+1); setPlaying(true);
      const edge = activeView===next && locale==='en' ? 'That’s the end of this model’s range. ' : '';
      return add(value,edge+frames[next+1].text+' '+content.why,'help');
    }
    const help = sceneExplanation({model,text:value,setting:activeView,content,frames,locale,part,check:item,tries});
    const reply = help ? null : await provider.current?.answer(value,activeView+1,signal);
    signal.throwIfAborted();
    if (reply?.step && content.settings[reply.step-1]) setScene(reply.step-1);
    setDoubt(true); setTries(n=>n+1);
    if (!passed) record(false);
    const message = help || reply?.lines?.join(' ') || (locale==='en' ?
      'I couldn’t connect that question to this example. Which part would you like to explore, '+content.input.toLowerCase()+' or the result?' : item.hint);
    setAid(message.slice(0,155));
    return add(value,message,'help');
  }
  async function send(value,choice=false) {
    if (!value.trim() || busy) return;
    pause(); setText(''); setPendingQuestion(value.trim()); setBusy(true); setSendError(false);
    const controller = task.current = new AbortController();
    try {
      const reply = await respond(value.trim(),controller.signal,choice);
      if (!controller.signal.aborted && (live.active || speechEnabled.current)) {
        const command = lessonIntent(value,activeView,content.settings.length).kind;
        if (command !== 'pause') narrate(reply,['change','replay','next'].includes(command));
      }
    } catch {
      if (!controller.signal.aborted) { setText(value); setSendError(true); }
    } finally {
      if (controller===task.current) { task.current = null; setBusy(false); setPendingQuestion(''); }
    }
  }
  const speechEnabled = useRef(false);
  function inspect(index) {
    pause(); setPart(null);
    setScene(index===item.setting ? null : index);
    setReplay(n=>n+1);
    if (model === 'trolley' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
  }
  const next = plan[step+1] && !evidence.passed.includes(step+1) ? step+1 : firstMissing;
  const chapter = [subject, selection?.classLevel?.replace(/^class[- ]?/i,'Class '), selection?.board].filter(Boolean).join(' · ');
  const lessonContext = <>
    <p>{item.explain}</p>
    {scene!=null && frames[scene+1].text !== current?.reply && <p className="gs-compare">{frames[scene+1].text}</p>}
  </>;
  const conversation = (
    <section className="gs-tutor" aria-labelledby="gs-current">
      {!ask && <p className="gs-kicker">{'Step '+(step+1)+' of '+plan.length}</p>}
      <h2 tabIndex={-1} id="gs-current" ref={focus}>{item.concept}</h2>
      {answering ? <details key={step + locale} className="gs-context">
        <summary>{t('In your lesson')}</summary>{lessonContext}
      </details> : lessonContext}
      {part && <p className="gs-compare">{partExplanation(model,part) || frames[activeView+1].text}</p>}
      <div aria-live="polite" aria-atomic="true" className="gs-response">
        {busy ? <div><small dir="auto">{pendingQuestion}</small><p>{t('Thinking…')}</p></div> : current &&
          <div data-result={current.result}>{(ask || current.result==='help') && <small dir="auto">{current.value}</small>}<p dir="auto">{current.reply}</p></div>}
      </div>
      {sendError && <p role="alert">{t('Couldn’t finish the reply. Send your question again.')}</p>}
      {finder.choices.map(row=><Link key={row.to} to={row.to}>{row.title}</Link>)}
      {((!ask && doubt) || scene!=null || (ask && part)) && <div className="gs-return">
        {!ask && doubt && <p>{locale==='en'?'Does that help? You can ask another question or try the check.':t('Back to question')}</p>}
        <button type="button" onClick={()=>{pause();const line=resume();add('Resume',line,'resume');if(live.active||speechEnabled.current)narrate(line);}}>
          <RotateCcw size={16}/>{ask?t('Restore lesson view'):'Resume lesson'}</button>
      </div>}
      {!passed && !ask && <div className="gs-prompt">
        <h3>{item.question}</h3>
        {item.choices.map((choice,i)=><button key={i} type="button" onClick={()=>send(choice,true)}><span>{String.fromCharCode(65+i)}</span>{choice}</button>)}
        <button type="button" className="gs-hint" onClick={()=>{pause();setAid(item.hint);add(t('Give a hint'),item.hint,'help');if(live.active)narrate(item.hint);}}><Lightbulb size={16}/>{t('Give a hint')}</button>
      </div>}
      {passed && !ask && <div className="gs-next">
        <span><Check size={16}/> {ready?'All checks complete':'Check complete'}</span>
        {ready ? <Link to={path('practice')}>{t('Practice')} <ArrowRight size={17}/></Link>
          : <button type="button" onClick={()=>move(next)}>{t('Next step')} <ArrowRight size={17}/></button>}
      </div>}
      {ask && !answering && !text && <button type="button" className="gs-suggestion" onClick={()=>send(t('Explain this part'))}>{t('Explain this part')}</button>}
      <form className="gs-form" onSubmit={e=>{e.preventDefault();void send(text);}}>
        <textarea aria-label={t('Ask or answer')} rows={2} maxLength={400} ref={input} readOnly={busy}
          placeholder={ask && current ? t('Ask a follow-up…') : ask || passed ? t('Ask about this model…') : 'Your answer or a question…'}
          value={text} onFocus={()=>{if (!busy) pause();}} onChange={e=>{if(playing || live.speaking) pause(); setText(e.target.value);setSendError(false);}}
          onKeyDown={e=>{if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing){e.preventDefault();void send(text);}}}/>
        {busy ? <button type="button" aria-label={t('Stop reply')} onClick={()=>{pause();input.current?.focus();}}><Square size={14} fill="currentColor"/></button>
          : <button type="submit" disabled={!text.trim()} aria-label={t('Send')}><ArrowUp size={19}/></button>}
      </form>
      <div className="gs-meta">
        <p className="gs-storage" role="status">{stored ? ask ? t('Chat is temporary') : 'Checks saved on this device · Chat is temporary' : t('Couldn’t save on this device. Keep this tab open.')}</p>
        {ask && <button className="gs-show-model" type="button" onClick={()=>{demo.current?.focus({preventScroll:true}); demo.current?.scrollIntoView({block:'start'});}}>
          {t(transcript?'Transcript':'View model')} <ArrowRight size={15} aria-hidden="true"/>
        </button>}
      </div>
      {earlier.length > 0 && <details className="gs-history">
        <summary>{t('Earlier questions and answers')} <span>({earlier.length})</span></summary>
        {earlier.map((m,i)=><div key={i} lang={m.locale}><strong dir="auto">{m.value}</strong><p dir="auto">{m.reply}</p></div>)}
      </details>}
    </section>
  );
  return <article className="lesson-stage guided-study" data-ask={ask || undefined} lang={locale} aria-label={content.name}>
    <header className="gs-head">
      <div>
        <Link to={ask ? path('learn') : back} aria-label={t('Back')}><ChevronLeft size={21}/></Link>
        <div><p>{chapter}</p><h1 tabIndex={-1} ref={heading}>{ask ? locale === 'en' ? 'Ask about '+content.name.toLowerCase() : t('Ask about')+' · '+content.name : content.name}</h1></div>
      </div>
      <div>
        <button type="button" onClick={()=>{pause();update({transcript:transcript ? null : '1'});}} disabled={unavailable}>
          {transcript?t('3D model'):t('Transcript')}
        </button>
        {savePlace && <button type="button" title={placeStatus?.text || t('Save my place')} aria-label={placeStatus?.text || t('Save my place')}
          onClick={savePlace} disabled={placeStatus?.role==='status'}><Bookmark size={18} fill={placeStatus?.role==='status'?'currentColor':'none'}/></button>}
        <select aria-label={t('Example language')} value={locale} onChange={e=>{pause();setDoubt(false);setScene(null);update({teach:e.target.value});}}>
          <option value="en">EN</option><option value="hi">हिं</option><option value="bn">বাং</option>
        </select>
      </div>
    </header>
    {placeStatus?.help || (placeStatus?.role==='alert' && <p role="alert">{placeStatus.text}</p>)}
    <div className="gs-columns">
      {ask && conversation}
      <section className="gs-demo" ref={demo} tabIndex={-1} aria-label={content.name}>
        <div className="gs-model">
          {!transcript ? <LessonCanvas model={model} setting={activeView} playing={playing} replay={replay} pose={pose} onCamera={setPose}
            onUnavailable={()=>setUnavailable(true)} onPart={setPart} locale={locale} onPause={pause}
            label={content.name+' · '+content.settings[activeView]+' · '+content.results[activeView]}/>
            : <div className="gs-transcript">
              {unavailable && <p role="status">{t('3D view is unavailable. You can still compare readings below.')}</p>}
              <h2>{t('Transcript')}</h2>
              {plan.map((point,i)=><p key={i} aria-current={i===step?'step':undefined}><strong>{point.concept}</strong> {point.explain}</p>)}
            </div>}
          <div className="gs-data">
            <div><p>{content.input}</p><div role="group" aria-label={content.input}>
              {content.settings.map((label,n)=><button key={label} type="button" aria-pressed={n===activeView} onClick={()=>inspect(n)}>{label}</button>)}
            </div></div>
            <output aria-live="polite">{content.results[activeView]}</output>
          </div>
        </div>
        <div className="gs-controls">
          <button type="button" aria-label={t('Previous step')} disabled={!step} onClick={()=>move(step-1,false)}><ChevronLeft size={19}/></button>
          <button type="button" className="gs-play" aria-label={t(playing || live.speaking?'Pause':'Play')} onClick={()=>{
            if (playing || live.speaking) pause();
            else {speechEnabled.current=true; narrate(scene==null ? reading(step) : frames[scene+1].text,true);}
          }}>{playing || live.speaking ? <Pause size={17}/> : <Play size={17}/>}</button>
          <button type="button" aria-label={t('Replay step')} onClick={()=>{pause();speechEnabled.current=true;narrate(scene==null ? reading(step) : frames[scene+1].text,true);}}><RotateCcw size={18}/></button>
          {!live.active && <button type="button" aria-label={t('Narration')} aria-pressed={!silent} onClick={()=>{stopMedia(); setSilent(!silent);}}>
            {silent ? <VolumeX size={18}/> : <Volume2 size={18}/>}</button>}
          <nav aria-label={t('Lesson steps')}>{plan.map((point,i)=><button type="button" key={i}
            aria-label={(i+1)+'. '+point.concept} title={point.concept} aria-current={i===step?'step':undefined}
            data-checked={evidence.passed.includes(i)} onClick={()=>move(i,false)}><span>{i+1}</span></button>)}</nav>
        </div>
        {caption && caption!==item.explain && caption!==current?.reply && (scene==null || caption!==frames[scene+1].text) && <p className="gs-compare">{caption}</p>}
        {audioError && <p role="status">{t('Voice unavailable. Follow the transcript.')}</p>}
      </section>
      {!ask && conversation}
    </div>
    <footer className="gs-footer">
      {review && <Link to={path('practice')}>Return to Practice <ArrowRight size={16}/></Link>}
      <Link to={ask ? path('learn') : path('ask')}>{ask?t('Back to lesson'):'Ask about this lesson'}</Link>
      {ask && <Link to={path('ask')+'&drafts=1'}>{t('Question drafts')}</Link>}
      {outline.source?.officialUrl && <a href={outline.source.officialUrl} target="_blank" rel="noopener noreferrer">{t('Open source')}</a>}
      <Link to={path('build')}>{t('Build')}</Link>
    </footer>
  </article>;
}

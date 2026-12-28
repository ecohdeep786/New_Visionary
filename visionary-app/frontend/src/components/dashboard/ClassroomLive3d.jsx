import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Check, ChevronRight, Radio, X } from 'lucide-react';
import { useClassroomLive3d } from '@/hooks/useClassroomLive3d';
import { exampleContent, exampleSubject } from '@/lib/chapterExamples';
import { lessonContent, lessonFrames, lessonCopy } from '@/lib/visualLesson';
import { liveCopy, liveStep, nextLiveFrame, openLiveScene } from '@/lib/liveLesson';
import { courses } from '@/lib/lessonCourses';
import { studyArt } from '@/lib/studyArt';
import ExampleLibrary from './ExampleLibrary';
import ExploreStage from './ExploreStage';
import LessonCanvas from './LessonCanvas';
import './classroom-live.css';

function LiveCheck({ activity, teacher, locale }) {
  const t=liveCopy(locale), [answer,choose]=useState(null);
  const correct=answer===activity.correct;
  return <div className="lesson-reflect class-live-question">
    <small>{t(teacher?'Students answer on their own devices.':'Your answer is private.')}</small>
    <h2>{activity.question}</h2>
    {teacher ? <>
      <ol>{activity.choices.map((text,i)=><li key={text} data-correct={correct && answer===i || undefined}>{text}</li>)}</ol>
      {!correct && <button type="button" onClick={()=>choose(activity.correct)}>{t('Show only to me')}</button>}
    </> : <div role="group" aria-label={activity.question}>
      {activity.choices.map((text,i)=><button type="button" key={text} aria-pressed={answer===i}
        onClick={()=>choose(i)}>{text}{correct && answer===i && <Check size={18}/>}</button>)}
    </div>}
    <p role="status">{answer!==null && (correct ? activity.why : activity.hint)}</p>
  </div>;
}

function LivePlayer({ channel, classroom, locale: fallback, review, close, enter }) {
  const {room,status,move,end}=channel;
  const directing=!review && room.controlling;
  const [local,setLocal]=useState(()=>review || (directing ? room.scene : null));
  const following=!review && !local;
  const scene=local ?? room.scene;
  const {model}=scene;
  const [options,setOptions]=useState({});
  const locale=options.teach ?? fallback;
  const t=liveCopy(locale), copy=lessonCopy(locale);
  const activity=useMemo(()=>lessonContent(model,locale),[model,locale]);
  const frames=useMemo(()=>lessonFrames(model,activity,locale),[model,activity,locale]);
  const prior=useRef(0);
  const {step,checking}=liveStep(scene,frames.length,prior.current);
  useEffect(()=>{if(!checking) prior.current=step;},[checking,step]);
  const ready=status==='online';
  function update(next) {
    // Only intentional changes made on this screen publish a pose. Inbound
    // snapshots never echo back. A learner's changes fork a private view.
    setLocal(next);
    if(directing) move(next);
  }
  function change(changes) {
    const frame=nextLiveFrame(changes,step,checking,frames.length);
    if(frame!==null) update({...scene,frame});
    setOptions(current=>({...current,...changes}));
  }
  const label=review?'Review':!ready?'Reconnecting…':directing?'Live':following?'Following':'Your view';
  const mode=review?'review':!ready?'pending':directing?'live':following?'following':'personal';
  const tools=<>
    {review && room?.sessionId && <button type="button" className="lesson-next" onClick={enter}>
      <Radio size={17}/>{t('Join live lesson')}</button>}
    {!review && !directing && !following &&
      <button type="button" className="lesson-next" onClick={()=>{
        setLocal(null);
        setOptions(current=>({teach:current.teach}));
      }}><Radio size={17}/>{t('Follow teacher')}</button>}
    {directing && <button type="button" className="class-live-end" onClick={end}>{t('End lesson')}</button>}
  </>;
  return <ExploreStage
    model={model} content={activity} frames={frames} step={step}
    state={{...options,check:checking?'1':undefined}} title={activity.name} subject={classroom.name}
    teacher={directing} locale={locale} onState={change} onBack={close} tools={tools}
    live={{mode,following,pose:scene,onCamera:camera=>update({...scene,...camera}),
      label:<b className="class-live-label" role="status">{t(label)}</b>,
      closeLabel:review?copy('Close'):t(directing?'Minimize lesson':'Leave lesson'),
      followControl:<button type="button" className="class-live-solo" onClick={()=>update({...scene})}>
        <Box size={16} aria-hidden="true"/>{t('Explore on my own')}</button>}}
    practice={<LiveCheck activity={activity} teacher={directing} locale={locale}/>}/>;
}

function StudentReview({ client, finished, locale, open, dismiss }) {
  const t=liveCopy(locale);
  const [saved,setSaved]=useState(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let current=true;
    client.savedLesson().then(value=>{ if(current) setSaved(value); })
      .catch(()=>{ if(current) setSaved(null); })
      .finally(()=>{ if(current) setBusy(false); });
    return ()=>{ current=false; };
  },[client]);
  const ended=client.reviewScene(finished?.id);
  const scene=ended || saved;
  if(!scene) return null;
  async function update() {
    setBusy(true);
    setError(false);
    try {
      setSaved(await client.savedLesson(ended?'save':'remove',finished?.id));
      dismiss();
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <div className="class-live-finished" role="status">
    <div>{t(ended?'Lesson ended':'Saved on this device')} · <strong>{exampleContent(scene.model,locale).name}</strong></div>
    <button type="button" onClick={()=>open(scene)}>{t('Review in 3D')}</button>
    <button type="button" disabled={busy} onClick={update}>
      {t(!ended?'Remove saved lesson':saved?'Replace saved lesson':'Save for later')}
    </button>
    {ended && <button type="button" disabled={busy} aria-label={lessonCopy(locale)('Close')} onClick={dismiss}><X size={17}/></button>}
    {error && <span role="alert">{t('Could not update this device. Try again.')}</span>}
  </div>;
}

function LessonDialog({ title, close, children }) {
  const ref=useRef(null);
  useEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className="lesson-dialog" aria-label={title}
    onKeyDown={event=>event.stopPropagation()} onCancel={event=>{event.preventDefault();close();}}>
    {children}
  </dialog>;
}

// The subscription lives with the authorized classroom, so a teacher can
// minimize the player and students can join late or return from classwork.
export default function ClassroomLive3d({ liveClient, teacher, classroom, locale, children }) {
  const channel=useClassroomLive3d(liveClient);
  const {room,status,retry,start}=channel;
  const t=liveCopy(locale);
  const [pending,setPending]=useState(false);
  const [joined,join]=useState(null);
  const [recent,remember]=useState(null);
  const [review,reviewModel]=useState(null);
  const [finished,finish]=useState(null);
  const session=room?.sessionId, model=room?.scene?.model;
  const ready=status==='online';
  const active=joined && session===joined.id;
  const subject=studyArt({subject:classroom.subject || classroom.name});
  const source=model && exampleContent(model,locale);
  useEffect(()=>{
    if(!pending) return;
    if(session && room.controlling) {
      join({id:session,model});
      remember(model);
    }
    if(session || !ready) setPending(false);
  },[pending,session,model,room?.controlling,ready]);
  useEffect(()=>{
    if(status==='unavailable') {
      join(null); finish(null); reviewModel(null);
    } else if(ready && joined && session!==joined.id) {
      if(!session) finish(joined);
      join(null);
    }
    if(session) finish(null);
  },[status,session,joined,ready]);
  function close() { join(null);reviewModel(null); }
  function enter() { reviewModel(null);join({id:session,model}); }
  const connect=status==='unavailable' ?
    <button className="class-live-retry" type="button" onClick={retry}>{t('Retry live lessons')}</button> :
    status==='retrying' && !session ? <small role="status">{t('Reconnecting…')}</small> : null;
  const picker=teacher && !session && !connect && <ExampleLibrary teacher compact locale={locale} disabled={!ready || pending}
    live={{trigger:t(pending?'Starting…':'Teach in 3D'),subject:recent?exampleSubject(recent):Object.hasOwn(courses,subject)?subject:'',
      start:t('Start live lesson'),audience:t('Students in {class} will see the model turn and follow each step.').replace('{class}',()=>classroom.name)}}
    initial={recent}
    onPick={(key,setting)=>{if(start(openLiveScene(key,setting))) {finish(null); setPending(true);}}}/>;
  return <>
    {session && <section className="class-live-banner" aria-label={t('Live lesson')}>
      <div className="class-live-print">
        <LessonCanvas preview model={model} setting={lessonFrames(model,source,locale)[room.scene.frame]?.setting ?? 0}/>
      </div>
      <div className="class-live-summary" role="status">
        <small><i/>{t(!ready?'Reconnecting…':teacher && !room.controlling?'Control is on your other screen.':'Live lesson')}</small>
        <strong>{source.name}</strong>
      </div>
      <button type="button" className="class-live-action" onClick={enter}>
        {t(room.controlling?'Resume lesson':'Join live lesson')}<ChevronRight size={16} aria-hidden="true"/>
      </button>
    </section>}
    {picker || connect ? <div className="class-live-row">{children}{picker || connect}</div> : children}
    {!teacher && !session && ready && <StudentReview client={liveClient} finished={finished}
      locale={locale} open={reviewModel} dismiss={()=>finish(null)} />}
    {teacher && finished && !session && ready && <div className="class-live-finished" role="status">
      <div>{t('Lesson ended')} · <strong>{exampleContent(finished.model,locale).name}</strong></div>
      <button type="button" aria-label={lessonCopy(locale)('Close')} onClick={()=>finish(null)}><X size={17}/></button>
    </div>}
    {(review || active || joined && !ready && status!=='unavailable') &&
      <LessonDialog title={t(review?'Review in 3D':'Live lesson')} close={close}>
        {active || (review && ready) ? <LivePlayer key={review?.model || session} channel={channel}
          classroom={classroom} locale={locale} review={review} close={close} enter={enter}/> :
          <div className="class-live-reconnect"><p role="status">{t('Reconnecting…')}</p>
            <button type="button" onClick={close}>{t('Leave lesson')}</button></div>}
      </LessonDialog>}
  </>;
}

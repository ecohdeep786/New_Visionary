import { useRef, useState } from 'react';
import { Presentation } from 'lucide-react';
import ProductAction from '@/components/ui/ProductAction';
import { lessonContent, lessonCopy, lessonFrames, lessonPosition } from '@/lib/visualLesson';
import { exampleSettings, teachingModel } from '@/lib/chapterExamples';
import { studyArt } from '@/lib/studyArt';
import ExploreStage from './ExploreStage';

function TeachingView({model,initialSetting,onSettingChange,locale:language,title,subject,source,close}) {
  const [state,change]=useState(()=> initialSetting !== undefined && initialSetting!==exampleSettings(model)
    ? {setting:String(initialSetting)} : {});
  const [revealed,reveal]=useState(false);
  const locale=state.teach ?? language;
  const t=lessonCopy(locale);
  const content=lessonContent(model,locale,title,studyArt({subject}));
  const frames=lessonFrames(model,content,locale);
  const step=lessonPosition(frames,state);
  const discussion=<div className="lesson-reflect">
    <h2>{content.question || content.name}</h2>
    {!content.choices ? content.results.map(prompt=><p key={prompt}>{prompt}</p>) : <>
      <ol>{content.choices.map((choice,k)=><li key={choice} data-correct={revealed && k===content.correct || undefined}>{choice}</li>)}</ol>
      {revealed ? <p role="status">{content.why}</p> :
        <ProductAction variant="primary" onClick={()=>reveal(true)}>{t('Reveal answer')}</ProductAction>}
    </>}
  </div>;
  return <ExploreStage teacher model={model} locale={locale} frames={frames} step={step} state={state}
    content={content} title={title || content.name} subject={subject} source={source} onBack={close}
    onState={changes=>{
      const next={...state,...changes};
      if(!next.check) reveal(false);
      change(next);
      onSettingChange?.(frames[lessonPosition(frames,next)].setting);
    }}
    practice={discussion} completion={<button type="button" className="lesson-next" onClick={close}>{t('Finish')}</button>}/>;
}

// The class sees only the lesson. No personal question, place or attempt is read.
export default function TeacherLesson({locale='en',title,subject,source,demonstration,label,ariaLabel,initialSetting,onSettingChange}) {
  const model=demonstration || teachingModel(title,subject && studyArt({subject})) || 'reading';
  const dialog=useRef(null);
  const [open,show]=useState(false);
  const t=lessonCopy(locale);
  const action=label || t(model==='reading'?'3D topic map':'Explore in 3D');
  return <>
    <ProductAction variant="quiet" aria-haspopup="dialog" aria-label={ariaLabel || action}
      onClick={()=>{show(true);dialog.current.showModal();}}>
      <Presentation size={18} aria-hidden="true"/>{action}
    </ProductAction>
    <dialog className="lesson-dialog" ref={dialog} aria-label={action}
      onKeyDown={event=>event.stopPropagation()} onClose={()=>show(false)}>
      {open && <TeachingView model={model} locale={locale} title={title} subject={subject} initialSetting={initialSetting} source={source}
        onSettingChange={onSettingChange} close={()=>dialog.current.close()}/>}
    </dialog>
  </>;
}

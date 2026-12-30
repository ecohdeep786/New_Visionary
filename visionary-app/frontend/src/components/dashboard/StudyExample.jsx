import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Blocks } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { exampleParams, examplePath } from '@/lib/curriculumLinks';
import { lessonCopy, lessonFrames, lessonPosition, lessonContent, lessonRoute } from '@/lib/visualLesson';
import { studyArt } from '@/lib/studyArt';
import { holdQuestion } from '@/lib/lessonQuestion';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import LessonCheck from './LessonCheck';
import LessonApplication from './LessonApplication';
import LessonCanvas from './LessonCanvas';
import ExploreStage from './ExploreStage';
import './study-example.css';

export function ExampleFigure({ model, content, setting, onSelect }) {
  return <figure className="example-figure">
    <LessonCanvas preview model={model} setting={setting}/>
    <figcaption>
      <fieldset>
        <legend>{content.input}</legend>
        <div className="example-switch">
          {content.settings.map((label, index) =>
            <button type="button" key={label} aria-pressed={index === setting} onClick={() => onSelect(index)}>{label}</button>)}
        </div>
      </fieldset>
      <output aria-live="polite" aria-atomic="true">{content.results[setting]}</output>
    </figcaption>
  </figure>;
}

function useParent(accountId, workspaceId, row) {
  const query=useCurriculumOutline(row ? accountId : null,workspaceId,row?.id);
  return query.isSuccess && !query.isPaused ? query.data : null;
}

export default function StudyExample({model,outline,locale:defaultLocale,heading,accountId,workspaceId,savePlace,placeStatus}) {
  const [params, updateParams] = useSearchParams();
  const navigate=useNavigate();
  const {node,trail,source}=outline;
  const subject=trail[0].title;
  const [parent,ancestor,book]=[trail.at(-2),trail.at(-3),trail.at(-4)];
  const route=lessonRoute(outline,[
    useParent(accountId,workspaceId,parent),
    useParent(accountId,workspaceId,ancestor?.kind!=='subject' && ancestor),
    useParent(accountId,workspaceId,book?.kind==='book' && book),
  ]);
  const state=exampleParams(params);
  const locale=state.teach ?? defaultLocale;
  const t=lessonCopy(locale);
  const content=lessonContent(model,locale,node.title,studyArt({subject}),outline);
  const frames=lessonFrames(model,content,locale);
  const step=lessonPosition(frames,state);
  const setting=frames[step].setting;
  const options={...state,frame:String(step),setting:String(setting)};
  const build=examplePath('build',node.id,options);
  const review=params.getAll('review').length===1 && params.get('review')==='practice';
  const practicePath=review && examplePath('practice',node.id,{...options,teach:locale,check:undefined});
  const {summary,record}=useExploreChecks();
  const previous=summary.attempts.find(item=>item.nodeId===node.id && item.example===model);
  const [answer,setAnswer]=useState({choice:null});
  const [keep,setKeep]=useState(true);
  const {choice,answered}=answer;
  const openingCheck=useRef(Boolean(state.check));
  useEffect(()=>{
    if(openingCheck.current && previous) setAnswer({choice:previous.choice,answered:true,saved:true});
    openingCheck.current=false;
  },[previous]);
  const correct=choice===content.correct;
  function update(changes) {
    const next=new URLSearchParams(params);
    if(changes.check==='1' && !state.check) setAnswer({choice:null});
    for(const [key,value] of Object.entries(changes)) {
      if(value===undefined) next.delete(key);
      else next.set(key,value);
    }
    updateParams(next,{replace:true,preventScrollReset:true});
  }
  const back=id=>'/dashboard/learn?'+new URLSearchParams({node:id});
  const nextLink=route.next ? examplePath('learn',route.next.id,{teach:state.teach}) : back(trail[0].id);
  const completion=<Link className="lesson-next" to={nextLink} title={route.next?.title || subject}>
    <span>{route.next ? t('Next topic') : t('Back to subject')}{route.next && <small>{route.next.title}</small>}</span>
    <ArrowRight size={18} aria-hidden="true"/></Link>;
  const practice=model==='reading' ? <div className="lesson-reflect">
    <h2>{content.name}</h2>
    {content.results.map(prompt=><p key={prompt}>{prompt}</p>)}
    <Link className="v-action-link" to={build}>{t('Start notes')}</Link>
  </div> : <LessonCheck content={content} setting={setting} t={t} answer={answer} onAnswer={setAnswer}
    keep={keep} setKeep={setKeep}
    record={(index,passed)=>record({nodeId:node.id, example:model, title:content.name || node.title,
      subject, choice:index, correct:passed})}
    onReview={value=>{
      update({setting:String(value),frame:String(value+1),check:undefined,transcript:undefined});
      heading?.current?.focus();
    }}>
    {correct && <LessonApplication model={model} locale={locale}/>}
    <div className="example-saved">
      <Link className="v-action-link" to="/dashboard/practice">{t('Practice queue')}</Link>
      {correct && <Link className="v-action-link" to={'/dashboard/notes?' + new URLSearchParams({
        new: '1', title: `${content.name} — notes`,
        body: `${content.why}\n\n${content.brief}`,
        sourceKind: 'curriculum', sourceId: node.id, sourceTitle: node.title,
      })}>{t('Save a note')}</Link>}
      <Link className="v-action-link" to={'/dashboard/tasks?' + new URLSearchParams({
        new: '1', title: `${content.name} — review check`,
        notes: `Review this Explore self-check from ${subject || node.title}. Re-open the example and explain the idea in your own words.`,
      })}>{t('Add revision task')}</Link>
    </div>
  </LessonCheck>;
  return <ExploreStage lessonScope={{accountId,workspaceId,nodeId:node.id,version:outline.release?.manifestDigest ?? outline.release?.id ?? node.id}}
    model={model} content={content} frames={frames} step={step} state={state}
    title={node.kind==='subject'?content.name:node.title} locale={locale} number={route.number ?? (node.kind==='subject'?1:null)} heading={heading} subject={subject}
    onState={update} onBack={()=>navigate(practicePath || back(node.id))} practice={practice} practiceComplete={answered && correct}
    returnToPractice={review && <Link className="lesson-return-practice" to={practicePath}>{t('Return to practice')}</Link>}
    savePlace={savePlace} placeStatus={placeStatus} source={source?.officialUrl}
    onAsk={(text,attach)=>{
      const lessonKey=text && holdQuestion(accountId,workspaceId,node.id,text,attach);
      navigate(examplePath('ask',node.id,options),{state:{lessonKey}});
    }}
    tools={<Link to={build}><Blocks size={17} aria-hidden="true"/>{t('Build')}</Link>}
    completion={(!state.check || (answered && correct) || model==='reading') && completion}/>;
}

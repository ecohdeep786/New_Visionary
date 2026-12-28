import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Lightbulb, Blocks, BookOpenCheck } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { exampleParams, examplePath } from '@/lib/curriculumLinks';
import { lessonCopy, lessonFrames, lessonPosition, lessonContent, lessonRoute } from '@/lib/visualLesson';
import { studyArt } from '@/lib/studyArt';
import { holdQuestion } from '@/lib/lessonQuestion';
import { useExploreChecks } from '@/hooks/useExploreChecks';
import { useCurriculumOutline } from '@/hooks/useCurriculumProgress';
import ProductAction from '@/components/ui/ProductAction';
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

function Comparisons({ content, setting, choose }) {
  return <div className="example-comparisons" role="group" aria-label={content.input}>
    {content.settings.map((option, i) => <button key={option} type="button" aria-pressed={setting === i}
      onClick={() => choose(i)}><strong>{option}</strong><span>{content.results[i]}</span></button>)}
  </div>;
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
  const {summary,record}=useExploreChecks();
  const previous=summary.attempts.find(item=>item.nodeId===node.id && item.example===model);
  const [savedState,setSavedState]=useState(null);
  const feedback=useRef(null);
  const [{choice,answered},setAnswer]=useState({choice:null,answered:false});
  const openingCheck=useRef(Boolean(state.check));
  useEffect(()=>{
    if(openingCheck.current && previous) setAnswer({choice:previous.choice,answered:true});
    openingCheck.current=false;
  },[previous]);
  function changeAnswer(next,checked=false) {
    setAnswer({choice:next,answered:checked});
    if(next===null) setSavedState(null);
  }
  const correct=choice===content.correct;
  function update(changes) {
    const next=new URLSearchParams(params);
    if(changes.check==='1' && !state.check) changeAnswer(null);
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
  </div> : <div className="example-page">
    <section className="example-text" aria-label={t('Check your understanding')}>
          <fieldset className="example-question">
            <legend>{content.question}</legend>
            {content.choices.map((label, index) => <label key={label}>
              <input type="radio" name="example-answer" value={index} checked={choice === index}
                onChange={() => changeAnswer(index)}/>{label}
            </label>)}
          </fieldset>
          <div role="status" className="example-result" ref={feedback}>
            {answered && <>
              <strong>{correct ? <CheckCircle2 size={20} aria-hidden="true"/> : <Lightbulb size={20} aria-hidden="true"/>}
                {t(correct ? 'That’s right' : 'Try again')}</strong>
              <p>{correct ? content.why : content.hint}</p>
              {!correct && <Comparisons content={content} setting={setting} choose={value => update({setting:String(value),frame:String(value+1)})}/>}
              {correct && <p className="example-reflect">{content.brief}</p>}
            </>}
          </div>
          {!(answered && correct) && <ProductAction variant="primary" disabled={choice === null || answered}
            onClick={() => {
              const isCorrect = choice === content.correct;
              changeAnswer(choice, true);
              setSavedState(record({ nodeId: node.id, example: model, title: content.name || node.title, subject, choice, correct: isCorrect }));
              requestAnimationFrame(() => feedback.current?.scrollIntoView({ block: 'nearest' }));
            }}>{t('Check answer')}</ProductAction>}
          {answered && <div className="example-saved" role="status" aria-live="polite">
            <BookOpenCheck size={17} aria-hidden="true" />
            <span>{savedState === false ? t('Couldn’t save this check on this device.') : t('Self-check saved on this device.')}</span>
            <Link className="v-action-link" to="/dashboard/practice">{t('Practice again')}</Link>
            <Link className="v-action-link" to={'/dashboard/notes?' + new URLSearchParams({
              new: '1', title: `${content.name} — notes`,
              body: `${content.why}\n\n${content.brief}`,
              sourceKind: 'curriculum', sourceId: node.id, sourceTitle: node.title,
            })}>{t('Save a note')}</Link>
            <Link className="v-action-link" to={'/dashboard/tasks?' + new URLSearchParams({
              new: '1', title: `${content.name} — review check`,
              notes: `Review this Explore self-check from ${subject || node.title}. Re-open the example and explain the idea in your own words.`,
            })}>{t('Add revision task')}</Link>
          </div>}
          {!answered && <small className="v-muted">{t('Ungraded self-check · saved when you check your answer')}</small>}
    </section>
  </div>;
  return <ExploreStage model={model} content={content} frames={frames} step={step} state={state}
    title={node.kind==='subject'?content.name:node.title} locale={locale} number={route.number ?? (node.kind==='subject'?1:null)} heading={heading} subject={subject}
    onState={update} onBack={()=>navigate(back(node.id))} practice={practice}
    savePlace={savePlace} placeStatus={placeStatus} source={source?.officialUrl}
    onAsk={(text,attach)=>{
      const lessonKey=text && holdQuestion(accountId,workspaceId,node.id,text,attach);
      navigate(examplePath('ask',node.id,options),{state:{lessonKey}});
    }}
    tools={<Link to={build}><Blocks size={17} aria-hidden="true"/>{t('Build')}</Link>}
    completion={(!state.check || (answered && correct) || model==='reading') && completion}/>;
}

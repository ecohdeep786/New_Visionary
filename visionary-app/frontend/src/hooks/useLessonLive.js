import { useCallback, useEffect, useRef, useState } from 'react';
import { lessonCheckpoints, assessExplanation, lessonIntent } from '../lib/guidedLesson.js';
import { lessonReply } from '../lib/lessonReply.js';
import { teachingCommand } from '../lib/lessonIntelligence.js';
import { lessonCopy } from '../lib/visualLesson.js';
import { checkEvidence, readLessonEvidence, recordLessonEvidence } from '../lib/lessonEvidence.js';
import { sceneExplanation } from '../lib/studyDialogue.js';
import { studyTutor } from '../services/studyTutor.js';

const words = (locale, en, hi, bn) => locale==='hi' ? hi : locale==='bn' ? bn : en;
const join = (...lines) => [...new Set(lines.filter(Boolean))].join(' ');
const neutral = { tries:0, scene:null, doubt:false, prompted:false, passed:false };
const normal = text => text.trim().toLowerCase().replace(/[.!?।]+$/u,'').replace(/\s+/g,' ');

function checkpoint({model,content,frames,locale,step,checking}) {
  if(model==='reading') return {explain:frames[step].text, question:content.results[frames[step].setting]};
  if(checking) return content;
  return lessonCheckpoints(model,content,frames,locale)[step];
}

export function lessonPrompt(lesson) {
  const check=checkpoint(lesson);
  return join(check.explain,check.question);
}

function understood(check,text) {
  const result=assessExplanation(check,text);
  if(result!=='retry' || /\b(not|never|or|isn['’]t|doesn['’]t)\b/i.test(text)) return result;
  if(check.choices?.[check.correct]==='It halves' &&
      /^(?:(?:it|the capacitance|capacitance|acceleration) (?:is|would be|becomes|drops to|falls to) )?(?:one half|half|halved|c\/2|50%)(?: as much| of (?:its|the) original(?: value)?)?$/i.test(normal(text))) return 'correct';
  if(check.choices?.[check.correct]==='It doubles' &&
      /^(?:it |(?:the )?current )?(?:doubles|becomes twice as (?:large|much)|is twice as much)$/i.test(normal(text))) return 'correct';
  return result;
}

function asksQuestion(text) {
  // Recognition can omit punctuation. A question that includes the answer
  // is not a demonstration of understanding.
  return /[?？]$/.test(text.trim()) ||
    /^(?:(?:please )?(?:what|why|how|where|which|when|would|can|could|is|does|do|will|should|show|explain|tell|help)\b|क्यों|क्या|समझ|मुझे समझ|কেন|কী|বুঝ|আমি বুঝ)/.test(normal(text));
}

function assessmentFeedback({locale,step,frames,content,checking},state,check,verdict,reply) {
  if(verdict==='correct') {
    const detail=check.why || check.explain || content.why;
    const more=step<frames.length-1 ? words(locale,'Ready for the next step?','अगला चरण देखें?','পরের ধাপে যাব?') :
      words(locale,'Try Practice when you’re ready.','अब अभ्यास कर सकते हो।','এবার অনুশীলন করতে পারো।');
    return reply(join(lessonCopy(locale)('That’s right')+'.',detail,checking ? null : more),
      {scene:null,passed:true,paused:false,doubt:false,prompted:false},{evidence:!checking});
  }
  const hint=state.tries ? check.explain || content.why : check.hint;
  const lead=state.tries ? words(locale,'Which part is unclear?','कौन सा हिस्सा समझ नहीं आया?','কোন অংশটি বুঝতে পারোনি?') :
    words(locale,'Tell me what you expect and why.','क्या होगा और क्यों?','কী হবে আর কেন বলো।');
  return reply(join(lead,hint,check.question),{tries:state.tries+1,prompted:true,aid:hint},{evidence:checking ? undefined : false});
}

function explanation(lesson,setting,part,question,tries,check) {
  const {model,content,frames,locale}=lesson;
  if(model==='reading') return join(frames[setting+1].text,content.why);
  if(locale==='en') {
    if(model==='trolley' && /(?:increase|double|larger|more).*(?:force|push)/i.test(question))
      return 'At fixed mass, doubling the net push doubles the acceleration. This trolley keeps the push at 6 N so you can compare different loads.';
    if(model==='current' && /(?:increase|double|higher).*(?:resist)/i.test(question))
      return 'At the same voltage, doubling resistance halves the current. This example holds the resistor at 3 ohms and changes the voltage.';
    if(model==='plates' && /(?:increase|double|higher).*(?:voltage)/i.test(question))
      return 'Twice the voltage puts twice the charge on these plates. Their capacitance stays the same because the area, material and gap are unchanged.';
  }
  return sceneExplanation({model,content,frames,setting,locale,part,check,text:question,tries});
}

// A temporary reading never commits a different frame. Only an explicit move
// updates the route. Transport owns cancellation and is the sole audio output.
export async function lessonLiveTurn(lesson, prior, text, {signal,tutor}={}) {
  signal?.throwIfAborted();
  const {model,content,frames,locale,step,checking,part}=lesson;
  const current=frames[step];
  const state={...neutral,...prior};
  const setting=state.scene ?? current.setting;
  const check=checkpoint(lesson);
  const q=normal(text);
  const command=teachingCommand(q);
  const intent=lessonIntent(text,setting,content.settings.length);
  const reply=(line,change={},effects={})=>({line,state:{...state,...change},...effects});
  if (!q || command==='stop' ||
      /^(?:please )?(?:i (?:want|would like) to (?:learn|study)|teach me (?!this|that|again)|let['’]s (?:learn|study)|learn about|मुझे सिखाओ|শিখতে চাই)/i.test(q) ||
      /\b(?:progress|dashboard|practi[cs]e|go to|switch to|build|projects?|workspace|my history)\b/i.test(q)) return null;
  if(intent.kind==='pause' || /^(?:pause (?:the )?(?:lesson|video)|रुको|थामो|থামো)$/.test(q)) {
    return reply(words(locale,'Take your time. I’ll wait here.','आराम से सोचो। मैं यहीं रुकता हूँ।','সময় নিয়ে ভাবো। আমি অপেক্ষা করব।'),{paused:true});
  }
  const back=/^(?:(?:please )?(?:go |move |take me )?back(?: one step)?|previous(?: step)?|पिछला चरण|पीछे|আগের ধাপ|পিছনে)$/.test(q);
  const proceed=intent.kind==='next' || intent.kind==='resume' || /^(?:continue|play|resume|आगे|चालू करो|পরের ধাপ|চালাও)$/.test(q)
    || (state.passed && !state.doubt && /^(?:yes|yes please|ready|हाँ|हां|হ্যাঁ)$/.test(q));
  const resume=()=>reply(lessonPrompt(lesson),{doubt:false,scene:null,paused:false,prompted:true},{animate:!checking});
  if(command==='teach' || /^(?:start|teach|explain this lesson|शुरू करो|শুরু করো)$/.test(q)) return resume();
  if(intent.kind==='replay' || /^(?:again|show me again|एक बार फिर|আবার)$/.test(q)) {
    return reply(state.scene===null ? lessonPrompt(lesson) : join(frames[setting+1].text,check.question),
      {paused:false,prompted:true},{animate:!checking,replay:true,requestedPlay:true});
  }
  if (state.scene!==null && /^(?:go back to (?:the )?lesson|back to (?:the )?lesson|return to (?:the )?lesson|yes|हाँ|হ্যাঁ)$/.test(q)) return resume();
  if ((back || proceed) && checking) {
    if(back) return reply(lessonPrompt({...lesson,checking:false}),neutral,{move:step});
    return reply(check.question,{prompted:true});
  }
  if(back || proceed) {
    if(state.doubt || state.scene!==null || (!back && state.paused)) return resume();
    if(!back && !state.passed && model!=='reading')
      return state.prompted ? reply(join(check.hint,check.question)) : resume();
    const target=step+(back?-1:1);
    if(target<0) return resume();
    if(!frames[target]) return reply(words(locale,
      'Try Practice to apply this to a new problem.','अब अभ्यास में एक नया सवाल हल करो।','এবার অনুশীলনে নতুন একটি প্রশ্ন চেষ্টা করো।'));
    return reply(lessonPrompt({...lesson,step:target}),{...neutral,prompted:true},{move:target,animate:true});
  }
  if(/^(?:quiz me|test me|ask me(?: a question)?|what should i predict|सवाल पूछो|প্রশ্ন করো)$/.test(q))
    return reply(check.question,{prompted:true});
  if(state.scene!==null && /^(?:compare (?:another|another setting)|another setting|another one|one more|एक और बदलाव|আরেকটা পরিবর্তন)$/.test(q)) {
    const next=(setting+1)%content.settings.length;
    return reply(frames[next+1].text,{scene:next,doubt:true,prompted:true},{animate:true,replay:true});
  }
  const fixed=model==='plates' && /\b(area|material|voltage|dielectric|charge)\b/i.test(q) ||
    model==='trolley' && /\b(force|push)\b/i.test(q) || model==='current' && /resist/i.test(q);
  const verdict=!asksQuestion(text) && model!=='reading' && (state.prompted || checking || intent.kind==='answer')
    ? understood(check,text) : null;
  if (verdict!=='correct' && intent.kind==='change' && !fixed && model!=='reading' && !checking) {
    const next=intent.setting;
    const comparison=setting===next ? words(locale,'That’s the end of this model’s range.','मॉडल की सीमा यहीं तक है।','মডেলের সীমা এখানেই।')
      : content.settings[setting]+' → '+content.settings[next]+'.';
    const question=words(locale, 'Shall we compare another setting or go back to the lesson?',
      'एक और बदलाव देखें या पाठ पर वापस जाएँ?', 'আরেকটা পরিবর্তন দেখব নাকি পাঠে ফিরব?');
    return reply(join(comparison,frames[next+1].text,question),
      {scene:next,doubt:true,prompted:true},{animate:true,replay:true});
  }
  if (verdict && (verdict==='correct' || (intent.kind==='answer' && (state.prompted || checking)))) {
    return assessmentFeedback(lesson,state,check,verdict,reply);
  }
  const relevant=/\b(?:this|that|here|it|these|part|explain|example|idea|stuck|confused|understand|hint|help|simpler|compare|model)\b|^(?:why|how come)$/.test(q) ||
    (model==='plates' && /gap|distance|capacitan|plates?|charge|field|arrow|dielectric|voltage|material|farad/.test(q)) ||
    (model==='trolley' && /trolley|load|push|mass|force|motion|accelerat/.test(q)) ||
    (model==='current' && /volt|current|resist|charge|circuit|ohm/.test(q)) || (locale!=='en' && intent.kind==='doubt');
  const help=relevant && explanation(lesson,setting,part,text,state.tries,check);
  let answer;
  if(!help && model!=='reading') {
    answer=lessonReply({model,step:setting+1,content,frames,locale,text});
    if(!answer && locale==='en') answer=await tutor?.answer(text,setting+1,signal);
    signal?.throwIfAborted();
  }
  if(!help && !answer && !relevant) return null;
  const aid=help || answer?.lines?.join(' ') || join(frames[setting+1].text,content.why);
  const scene=!checking && answer?.step>0 && answer.step<frames.length-1 ? answer.step-1 : state.scene;
  return reply(join(aid,check.question),{tries:state.tries+1,aid:check.hint,scene,doubt:true,prompted:true},
    {animate:scene!==state.scene,evidence:checking || model==='reading' ? undefined : false});
}

// Keep workspace identifiers, student annotations and saved progress local.
// The planner needs only the authored scene and the part being inspected.
export function lessonScene({model,step,checking,frames,part},scene) {
  return {model,step,setting:checking ? frames[step].setting : scene ?? frames[step].setting,
    checking:Boolean(checking),part:typeof part==='string' ? part.trim().slice(0,80) || null : null};
}

// Plans can select one supported player action. A frame and a model setting
// have different index spaces. A comparison must not commit a frame change.
export function lessonAction(lesson,prior,plan,{signal,text}={}) {
  signal?.throwIfAborted();
  if(!plan || typeof plan!=='object' || Array.isArray(plan) ||
    Object.keys(plan).some(k=>!['reply','action','target'].includes(k)) ||
    typeof plan.reply!=='string' || !plan.reply.trim() || plan.reply.length>3500) return null;
  const {action,target}=plan;
  const {model,checking,frames,content}=lesson;
  if(action==='move' || action==='compare') {
    const count=action==='move' ? frames.length : content.settings.length;
    if(!Number.isInteger(target) || target<0 || target>=count) return null;
  } else if(target!==undefined) return null;

  const state={...neutral,...prior};
  const reply=(line=plan.reply.trim(),change={},effects={})=>({line,state:{...state,...change},...effects});
  switch(action) {
    case 'answer': return reply();
    case 'pause': return reply(undefined,{paused:true});
    case 'play':
    case 'replay':
      return reply(undefined,{paused:false},{animate:!checking,replay:!checking && action==='replay',requestedPlay:true});
    case 'restore':
      return reply(undefined,{scene:null,doubt:false,paused:false},{animate:!checking});
    case 'compare':
      if(checking) return null;
      return reply(undefined,{scene:target,doubt:true,paused:false},{animate:true,replay:true});
    case 'move':
      return {line:plan.reply.trim(),state:{...neutral},move:target,animate:true};
    case 'quiz':
      return reply(checkpoint(lesson).question,{scene:null,prompted:true});
    case 'hint':
      return reply(undefined,{aid:checkpoint(lesson).hint,doubt:true});
    case 'assess': {
      const check=checkpoint(lesson);
      // Never use a provider's claim of correctness or its paraphrase of
      // the answer. Only the student's own reply can establish evidence.
      if(model==='reading') return reply(join(check.question,content.why));
      if(typeof text!=='string' || !text.trim() || asksQuestion(text))
        return reply(check.question,{prompted:true});
      return assessmentFeedback(lesson,state,check,understood(check,text),reply);
    }
    default: return null;
  }
}

function evidenceFor({accountId,workspaceId,nodeId,version},model) {
  const saved=readLessonEvidence(accountId,workspaceId,nodeId);
  return saved.model===model && saved.version===version ? saved : readLessonEvidence();
}

export function useLivePlace(scope,model,locale,step) {
  const {accountId,workspaceId,nodeId,version}=scope || {};
  useEffect(()=>{
    if(!accountId || !workspaceId || !nodeId || model==='reading') return;
    const saved=evidenceFor({accountId,workspaceId,nodeId,version},model);
    recordLessonEvidence(accountId,workspaceId,nodeId,{...saved,model,version,locale,step});
  },[accountId,workspaceId,nodeId,version,model,locale,step]);
}

export function useLessonLive({model,content,frames,locale,step,checking,lessonScope,enabled,play,onState,motionAllowed}) {
  const [scene,setScene]=useState(null);
  const [part,onPart]=useState(null);
  const [replay,restart]=useState(0);
  const current=useRef(neutral), provider=useRef(null);
  const key=enabled ? 'lesson:'+(lessonScope?.nodeId || model)+':'+model+':'+locale : null;
  const lesson={model,content,frames,locale,step,checking,part};
  const latest=useRef(lesson);
  useEffect(()=>{latest.current=lesson;});
  useEffect(()=>{
    if(!key || model==='reading') return;
    const tutor=studyTutor({...latest.current,teacher:false});
    provider.current=tutor;
    return ()=>{provider.current=null;tutor.dispose();};
  },[key,model]);
  const clear=useCallback(()=>{
    current.current=neutral;
    setScene(null);onPart(null);
  },[]);
  useEffect(clear,[key,checking,clear]);
  function begin() {
    // Resuming the authored explanation leaves attempts and evidence intact.
    current.current={...current.current,scene:null,doubt:false,paused:false,prompted:true};
    setScene(null);
    return lessonPrompt(lesson);
  }
  function apply(result) {
    if (!result) return null;
    const {state,line,animate,move,evidence}=result;
    if (lessonScope && typeof evidence==='boolean' && !checking) {
      const {accountId,workspaceId,nodeId,version}=lessonScope;
      const before=evidenceFor(lessonScope,model);
      const next=checkEvidence(before,step,checkpoint(lesson).concept,evidence,frames.length,current.current.aid?.slice(0,155));
      recordLessonEvidence(accountId,workspaceId,nodeId,{...next,model,locale,version,step});
    }
    current.current=state;
    setScene(state.scene);
    if (move!==undefined) {
      onPart(null);
      onState({frame:String(move),setting:String(frames[move].setting),check:undefined});
    }
    if(result.replay) restart(n=>n+1);
    if(animate && (result.requestedPlay || motionAllowed())) play(true);
    return line;
  }
  async function onTurn(text,{signal}) {
    play(false);
    const result=await lessonLiveTurn(lesson,current.current,text,{signal,tutor:provider.current});
    signal.throwIfAborted();
    return apply(result);
  }
  function getLesson() {
    return lessonScene(lesson,current.current.scene);
  }
  function onPlan(plan,details) {
    const result=lessonAction(lesson,current.current,plan,details);
    if(!result) return null;
    play(false);
    return apply(result);
  }
  return {scene,replay,onPart,begin,clear,
    handlers:{contextKey:key,locale,onTurn,getLesson,onPlan,onInterrupt:()=>play(false)}};
}

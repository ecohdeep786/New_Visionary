import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { lessonLiveTurn, lessonPrompt } from '../src/hooks/useLessonLive.js';

function context(model='plates',step=2,locale='en') {
  const content=lessonContent(model,locale);
  return {model,step,locale,content,frames:lessonFrames(model,content,locale)};
}

test('a question changes the demonstration without moving the lesson or awarding evidence',async()=>{
  const lesson=context();
  const change=await lessonLiveTurn(lesson,null,'What happens if I increase this?');
  assert.equal(change.state.scene,2);
  assert.equal(change.move,undefined);
  assert.equal(change.evidence,undefined);
  assert.match(change.line,/3d/);
  const replay=await lessonLiveTurn(lesson,change.state,'Show that again');
  assert.equal(replay.replay,true);
  assert.equal(replay.state.scene,2);
  const pause=await lessonLiveTurn(lesson,replay.state,'Pause');
  assert.equal(pause.state.paused,true);
  const resume=await lessonLiveTurn(lesson,pause.state,'Continue');
  assert.equal(resume.state.scene,null);
  assert.equal(resume.move,undefined);
  assert.equal(resume.line,lessonPrompt(lesson));
  assert.match(resume.line,/2d/);
  assert.equal(resume.evidence,undefined);
});

test('an inspected part is explained in context, with a retry before a verified step change',async()=>{
  const lesson={...context(),part:'Electric field arrows'};
  const doubt=await lessonLiveTurn(lesson,null,'Explain this part');
  assert.match(doubt.line,/positive test charge/);
  const incomplete=await lessonLiveTurn(lesson,doubt.state,'yes');
  assert.equal(incomplete.evidence,false);
  assert.match(incomplete.line,/Why does the capacitance/);
  const retry=await lessonLiveTurn(lesson,incomplete.state,'It doubles');
  assert.equal(retry.evidence,false);
  assert.match(retry.line,/Which part is unclear/);
  const correct=await lessonLiveTurn(lesson,retry.state,'The distance is in the denominator so doubling the gap halves capacitance');
  assert.equal(correct.evidence,true);
  const next=await lessonLiveTurn(lesson,correct.state,'continue');
  assert.equal(next.move,3);
  assert.match(next.line,/18 pF/);
  const back=await lessonLiveTurn({...lesson,step:3},next.state,'go back');
  assert.equal(back.move,2);
  assert.match(back.line,/2d/);
});

test('fixed variables, temporary trolley runs and localized reasoning',async()=>{
  const force=await lessonLiveTurn(context('trolley',1),null,'What happens if I increase the force?');
  assert.equal(force.state.scene,null);
  assert.match(force.line,/doubling the net push/);
  const mass=await lessonLiveTurn(context('trolley',1),null,'What if I increase the load?');
  assert.equal(mass.state.scene,1);
  assert.match(mass.line,/2 kg/);
  const hindi=await lessonLiveTurn(context('plates',2,'hi'),{prompted:true},'दूरी बढ़ने से धारिता कम होती है');
  assert.equal(hindi.evidence,true);
  const bengali=await lessonLiveTurn(context('plates',2,'bn'),{prompted:true},'দূরত্ব বাড়লে ধারকত্ব কম হয়');
  assert.equal(bengali.evidence,true);
});

test('a spoken response during the existing self-check never submits it',async()=>{
  const lesson={...context(),checking:true};
  const result=await lessonLiveTurn(lesson,null,'It halves');
  assert.equal(result.evidence,false);
  assert.equal(result.move,undefined);
  assert.match(result.line,/denominator/);
  const back=await lessonLiveTurn(lesson,result.state,'go back');
  assert.equal(back.move,2);
});

test('a question without punctuation stays a question, a natural explanation unlocks the next step',async()=>{
  const lesson=context();
  const ask=await lessonLiveTurn(lesson,{prompted:true},'Why is distance in the denominator');
  assert.notEqual(ask.evidence,true);
  assert.match(ask.line,/Why does the capacitance fall/);
  const answer=await lessonLiveTurn(lesson,ask.state,'If I double the gap, capacitance halves');
  assert.equal(answer.evidence,true);
  assert.equal(answer.state.scene,null);
  const next=await lessonLiveTurn(lesson,answer.state,'Yes please');
  assert.equal(next.move,3);
  const nav=await lessonLiveTurn(lesson,{prompted:true},'I want to practice');
  assert.equal(nav,null);
});

test('navigation and unknown topics fall through, interrupted remote replies cannot change the scene',async()=>{
  const lesson=context();
  assert.equal(await lessonLiveTurn(lesson,null,'I want to learn about frogs'),null);
  assert.equal(await lessonLiveTurn(lesson,null,'What is the capital of France?'),null);
  const request=new AbortController();
  const tutor={answer:async()=>{request.abort();return {step:3,lines:['late']};}};
  await assert.rejects(lessonLiveTurn(lesson,null,'Does frequency affect storage?',{tutor,signal:request.signal}),{name:'AbortError'});
});

test('a comparison answers the question before returning to a different teaching objective',async()=>{
  const lesson=context('plates',0);
  const demo=await lessonLiveTurn(lesson,null,'What if I increase the gap?');
  assert.equal(demo.state.scene,1);
  assert.match(demo.line,/C\/2/);
  assert.doesNotMatch(demo.line,/Which way/);
  const compare=await lessonLiveTurn(lesson,demo.state,'another setting');
  assert.equal(compare.state.scene,2);
  const original=await lessonLiveTurn(lesson,compare.state,'Back to the lesson');
  assert.equal(original.state.scene,null);
  assert.match(original.line,/Which way/);
});

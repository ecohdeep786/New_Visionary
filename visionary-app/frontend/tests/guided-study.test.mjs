import {test} from 'node:test';
import assert from 'node:assert/strict';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { exampleModels } from '../src/lib/chapterExamples.js';
import { lessonCheckpoints, lessonIntent, assessExplanation } from '../src/lib/guidedLesson.js';
import { readLessonEvidence, recordLessonEvidence, checkEvidence } from '../src/lib/lessonEvidence.js';
import { sceneExplanation } from '../src/lib/studyDialogue.js';
import { studyTutor } from '../src/services/studyTutor.js';

function lesson(model='plates', locale='en') {
  const content = lessonContent(model,locale);
  const frames = lessonFrames(model,content,locale);
  return {model, locale, content, frames, plan:lessonCheckpoints(model,content,frames,locale)};
}
test('every authorized example has a usable, ordered, non-affirmation check in all lesson languages', () => {
  for (const model of exampleModels) for (const locale of ['en','hi','bn']) {
    const {plan,content} = lesson(model,locale);
    for (const item of plan) {
      const key = model+' '+locale+' '+item.concept;
      assert.ok(item.question && item.explain && item.hint && content.settings[item.setting],key);
      assert.notEqual(assessExplanation(item,'yes'),'correct',key);
      if (item.choices.length) assert.equal(assessExplanation(item,item.choices[item.correct]),'correct',key);
      else assert.ok(item.accepts,key);
    }
  }
});
test('inverse explanations require reasoning and reject contradictory predictions', () => {
  const item = lesson().plan[2];
  for (const value of ['yes','no','I understand','the gap','it halves','capacitance doubles because the gap is in the denominator','it is not inverse'])
    assert.notEqual(assessExplanation(item,value),'correct',value);
  for (const value of ['C is inversely proportional to distance','As the gap widens capacitance decreases','When you double the distance it halves','दूरी बढ़ने से धारिता कम होती है','দূরত্ব বাড়ালে ধারকত্ব কমে'])
    assert.equal(assessExplanation(item,value),'correct',value);
});
test('demonstration clamps the setting, never advances the learner, and answers use the visible example', () => {
  const l=lesson();
  assert.deepEqual(lessonIntent('what happens if I increase this?',0,3),{kind:'change',setting:1});
  assert.equal(lessonIntent('what if I increase it?',2,3).setting,2);
  assert.equal(lessonIntent('show that again',0,3).kind,'replay');
  assert.equal(lessonIntent('continue',0,3).kind,'resume');
  assert.equal(lessonIntent('it halves',1,3).kind,'answer');
  assert.match(sceneExplanation({...l,setting:1,text:'Why is that?',check:l.plan[2]}),/C\/2/);
  assert.match(sceneExplanation({...l,setting:0,text:'What about voltage?',check:l.plan[1]}),/battery/);
});
test('refresh restores scoped progress, distinguishes helpful explanations and does not retain utterances', () => {
  const memory = new Map(), store = {getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
  const {plan}=lesson();
  let state = readLessonEvidence('a','p','n',store);
  state = checkEvidence(state,2,plan[2].concept,false,plan.length);
  state = checkEvidence(state,2,plan[2].concept,true,plan.length,'Compare equal fractions');
  state = checkEvidence(state,2,plan[2].concept,true,plan.length);
  assert.equal(state.ready,false);
  assert.deepEqual(state.passed,[2]);
  assert.equal(recordLessonEvidence('a','p','n',{...state,step:2,question:'private',pose:{yaw:0,pitch:.1,zoom:1.2}},store),true);
  const saved=readLessonEvidence('a','p','n',store);
  assert.deepEqual(saved.helped,['Compare equal fractions']);
  assert.deepEqual(saved.difficulties,[plan[2].concept]);
  assert.equal(saved.step,2);
  assert.equal(saved.pose.zoom,1.2);
  assert.ok(![...memory.values()].join('').includes('private'));
  for(const args of [['b','p','n'],['a','s','n'],['a','p','m']]) assert.deepEqual(readLessonEvidence(...args,store).concepts,[]);
  for(const [i,item] of plan.entries()) state=checkEvidence(state,i,item.concept,true,plan.length);
  assert.equal(state.ready,true);
  assert.equal(recordLessonEvidence('a','p','n',state,{setItem(){throw Error('quota');}}),false);
});
test('a stopped model turn cannot speak over a new question or issue an unapproved action', async () => {
  const l=lesson();
  const controller=new AbortController();
  const adapter=studyTutor(l,()=>({open:async()=>{},ask:async()=>({index:500,url:'invalid'}),dispose(){}}));
  assert.equal(await adapter.answer('purple elephant',0,controller.signal),null);
  controller.abort();
  await assert.rejects(adapter.answer('why?',1,controller.signal),/abort/i);
  adapter.dispose();
});

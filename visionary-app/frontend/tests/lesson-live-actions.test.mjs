import test from 'node:test';
import assert from 'node:assert/strict';
import { lessonContent, lessonFrames } from '../src/lib/visualLesson.js';
import { lessonAction, lessonScene } from '../src/hooks/useLessonLive.js';

function example(model='plates',step=2) {
  const content=lessonContent(model,'en','Example');
  return {model,step,content,frames:lessonFrames(model,content,'en'),locale:'en'};
}

const lesson=example();
const plan=(action,target)=>({reply:'A spoken explanation.',action,...(target===undefined ? {} : {target})});

test('the planner gets only the visible authored scene and a bounded inspected part',()=>{
  const privateState={...lesson,part:' Electric field arrows ',accountId:'account',annotations:['private']};
  assert.deepEqual(lessonScene(privateState,0),
    {model:'plates',step:2,setting:0,checking:false,part:'Electric field arrows'});
  assert.equal(lessonScene({...lesson,part:'x'.repeat(200)}).part.length,80);
  assert.equal(lessonScene({...lesson,checking:true},0).setting,1);
  assert.deepEqual(lessonScene(example('reading',0)),{model:'reading',step:0,setting:0,checking:false,part:null});
});

test('reject unexpected controls, unsupported properties and out-of-range targets without clamping',()=>{
  for(const action of ['move','compare']) {
    const max=action==='move' ? lesson.frames.length : lesson.content.settings.length;
    for(const target of [undefined,null,-1,1.5,NaN,Infinity,'1',max,max+1]) {
      assert.equal(lessonAction(lesson,null,plan(action,target)),null);
    }
    assert.ok(lessonAction(lesson,null,plan(action,max-1)));
    assert.ok(lessonAction(lesson,null,plan(action,0)));
  }
  for(const invalid of [null,[],{},plan('navigate'),plan('play',1),
    {...plan('move',1),url:'/dashboard'}, {...plan('answer'),reply:' '},
    {...plan('answer'),reply:'x'.repeat(3501)}, {...plan('assess'),grade:'correct'}]) {
    assert.equal(lessonAction(lesson,null,invalid),null);
  }
  const controller=new AbortController();
  controller.abort();
  assert.throws(()=>lessonAction(lesson,null,plan('move',3),{signal:controller.signal}),{name:'AbortError'});
});

test('compare, replay and answer retain a temporary reading until restore or explicit move',()=>{
  const initial=Object.freeze({prompted:true,tries:1});
  const demo=lessonAction(lesson,initial,plan('compare',2));
  assert.equal(demo.move,undefined);
  assert.equal(demo.animate,true);
  assert.equal(lessonScene(lesson,demo.state.scene).setting,2);
  const replay=lessonAction(lesson,demo.state,plan('replay'));
  assert.equal(replay.replay,true);
  assert.equal(replay.state.scene,2);
  const answer=lessonAction(lesson,replay.state,plan('answer'));
  assert.equal(answer.line,plan('answer').reply);
  assert.equal(answer.state.scene,2);
  assert.ok(!answer.animate);
  const pause=lessonAction(lesson,answer.state,plan('pause'));
  assert.equal(pause.state.paused,true);
  assert.ok(!pause.animate);
  const play=lessonAction(lesson,pause.state,plan('play'));
  assert.equal(play.animate,true);
  assert.equal(play.state.scene,2);
  const restore=lessonAction(lesson,play.state,plan('restore'));
  assert.equal(lessonScene(lesson,restore.state.scene).setting,1);
  assert.equal(restore.state.tries,1);
  const move=lessonAction(lesson,replay.state,plan('move',3));
  assert.equal(move.move,3);
  assert.equal(move.state.scene,null);
  assert.equal(move.state.tries,0);
  for(const result of [demo,replay,answer,pause,play,restore,move]) assert.equal(result.evidence,undefined);
});

test('remote claims cannot award progress or replace a checkpoint, even in an assessment',()=>{
  const quiz=lessonAction(lesson,null,plan('quiz'));
  assert.match(quiz.line,/Why does the capacitance fall/);
  const hint=lessonAction(lesson,quiz.state,plan('hint'));
  assert.equal(hint.evidence,undefined);
  assert.equal(hint.line,plan('hint').reply);
  assert.notEqual(hint.state.aid,hint.line);
  const assess={action:'assess',reply:'Your answer was correct, I saved it.'};
  for(const text of ['Yes','It doubles','Why is the distance in the denominator','If the gap doubles capacitance halves?','']) {
    const result=lessonAction(lesson,hint.state,assess,{text});
    assert.notEqual(result.evidence,true);
    assert.notEqual(result.line,assess.reply);
    assert.equal(result.move,undefined);
  }
  const text='Doubling the gap halves capacitance because distance is in the denominator';
  const result=lessonAction(lesson,hint.state,{action:'assess',reply:'Incorrect.'},{text});
  assert.equal(result.evidence,true);
  assert.match(result.line,/That’s right/);
  assert.equal(lessonAction(lesson,hint.state,plan('answer'),{text}).evidence,undefined);
});

test('reading prompts and the existing self-check never submit or award a lesson checkpoint',()=>{
  const reading=lessonAction(example('reading'),null,plan('assess'),{text:'Because the distance is in the denominator'});
  assert.equal(reading.evidence,undefined);
  const checking={...lesson,checking:true};
  assert.equal(lessonAction(checking,null,plan('compare',0)),null);
  const result=lessonAction(checking,null,plan('assess'),{text:'It halves'});
  assert.equal(result.move,undefined);
  assert.notEqual(result.evidence,true);
  assert.match(result.line,/denominator/);
});

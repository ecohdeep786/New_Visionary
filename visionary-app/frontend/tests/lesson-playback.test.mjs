import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { findElement, screenRoot, screenServer } from './helpers/reactScreen.mjs';
import { lessonClock } from '../src/lib/lessonPlayback.js';
import { readLessonHelp } from '../src/lib/lessonQuestion.js';
import { createStudentLive } from '../src/lib/studentLiveSession.js';
import { lessonContent, lessonCopy, lessonFrames } from '../src/lib/visualLesson.js';
import { studentLiveCopy } from '../src/lib/studentLiveCopy.js';

test('a replay resets the demonstration only, while a committed move discards the old position', () => {
  let now=0;
  const clock=lessonClock(()=>now);
  clock.select('en:2',null,0);
  clock.start();
  now=4200;
  clock.pause();
  now+=5000;
  assert.equal(clock.elapsed(),4200);
  clock.select('en:2',0,1);
  clock.start();
  now+=3000;
  assert.equal(clock.elapsed(),3000);
  clock.select('en:2',0,2);
  assert.equal(clock.elapsed(),0);
  now+=900;
  clock.select('en:2',null,2);
  assert.equal(clock.elapsed(),4200);
  clock.select('en:2',1,3);
  now+=1300;
  clock.select('en:3',null,3);
  assert.equal(clock.elapsed(),0);
  now+=1300;
  clock.select('bn:3',null,3);
  assert.equal(clock.elapsed(),0);
});

test('Learn and Live expose localized recovery, step and return labels',()=>{
  for(const language of ['hi','bn']) {
    for(const key of ['Return to practice','Step {n} of {total}','Resume step {n}']) {
      assert.notEqual(lessonCopy(language)(key),key);
    }
    for(const key of ['Text only','Offline','Mic unavailable','Allow mic','No audio','Try again']) {
      assert.notEqual(studentLiveCopy(language)(key),key);
    }
  }
});

test('local narration resumes at the last reported word, ignoring cancelled voice events',()=>{
  const cue={}, spoken=[];
  const speech={getVoices:()=>[{localService:true,lang:'en-IN'}],
    speak(item){spoken.push(item);},cancel(){}};
  let starts=0;
  const read=text=>readLessonHelp({
    speech,Utterance:class {constructor(line){this.text=line;}},
    locale:'en',lines:[text],cue,onStart:()=>{starts++;},finish:()=>{},
  });
  const text='The first part. The second part.';
  const stop=read(text);
  assert.equal(starts,0);
  spoken[0].onstart();
  assert.equal(starts,1);
  spoken[0].onboundary({charIndex:text.indexOf('The second')});
  stop();
  spoken[0].onboundary({charIndex:0});
  spoken[0].onend();
  const clear=read(text);
  assert.equal(spoken[1].text,'The second part.');
  spoken[1].onstart();
  spoken[1].onend();
  clear();
  const finish=read(text);
  assert.equal(spoken[2].text,text);
  finish();
});

test('the closed Live control exposes each phase and distinguishes text, device failure and offline', async t=>{
  const server=await screenServer({
    'lib/studentLiveSession.js':'export const createStudentLive=()=>window.live, inactiveLive={};',
  });
  t.after(()=>server.close());
  const {StudentLiveProvider,StudentLiveBar}=await server.ssrLoadModule('/src/components/student/StudentLive.jsx');
  const root=screenRoot(t);
  globalThis.document=window.document=new EventTarget();
  t.after(()=>{delete globalThis.document;});
  let state,trigger,announcement;
  window.live={mount(){},snapshot:()=>state};
  function Probe() {
    const control=StudentLiveBar();
    const tree=control.type(control.props);
    trigger=findElement(tree,node=>node.props?.['data-state-live']);
    announcement=findElement(tree,node=>node.props?.role==='status');
    return null;
  }
  for(const [phase,mic,expected,notice='',textOnly=false] of [
    ['connecting','opening','Connecting…'],['listening','listening','Listening'],
    ['hearing','hearing','Hearing you'],['processing','listening','Thinking…'],
    ['speaking','listening','Speaking'],['muted','off','Mic muted'],
    ['paused','off','Live paused'],['reconnecting','opening','Reconnecting…'],
    ['reconnecting','off','Offline','offline'],['paused','off','Allow mic','denied'],
    ['paused','off','Mic unavailable','missing'],['muted','off','Text only','',true],
    ['listening','listening','No audio','voice'],
  ]) {
    state={phase,mic,open:true,transcript:[],muted:phase==='muted',notice,textOnly};
    await act(async()=>root.render(h(StudentLiveProvider,{locale:'en'},h(Probe))));
    const html=renderToStaticMarkup(trigger);
    assert.ok(html.includes('class="sl-phase">'+expected+'</span>'),expected);
    assert.ok(html.includes('data-mic="'+mic+'"'));
    assert.ok(announcement.props['aria-atomic']);
  }
});

test('Home owns the Live control on first desktop layout until the heading scrolls away', async t=>{
  const server=await screenServer({
    'lib/studentLiveSession.js':'export const createStudentLive=()=>({mount(){}}), inactiveLive={};',
  });
  t.after(()=>server.close());
  const {StudentLiveProvider,StudentLiveBar,StudentHomeLive}=await server.ssrLoadModule('/src/components/student/StudentLive.jsx');
  const root=screenRoot(t);
  const width=Object.assign(new EventTarget(),{matches:true});
  window.matchMedia=()=>width;
  const main=Object.assign(new EventTarget(),{getBoundingClientRect:()=>({top:64})});
  let rect={height:0,bottom:0},afterLayout,atHome;
  const header={getBoundingClientRect:()=>rect};
  const slot={nodeType:1,isConnected:true,closest:selector=>selector==='#main'?main:header};
  globalThis.requestAnimationFrame=callback=>{afterLayout=callback;return 1;};
  globalThis.cancelAnimationFrame=()=>{};
  t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;});
  function Probe() {
    const host=StudentHomeLive();
    host.ref.current=slot;
    atHome=StudentLiveBar().containerInfo===slot;
    return null;
  }
  await act(async()=>root.render(h(StudentLiveProvider,{locale:'en'},h(Probe))));
  assert.equal(atHome,true);
  rect={height:48,bottom:140};
  await act(async()=>afterLayout());
  assert.equal(atHome,true);
  rect.bottom=59;
  await act(async()=>{main.dispatchEvent(new Event('scroll'));});
  assert.equal(atHome,false);
  rect.bottom=140;
  await act(async()=>{main.dispatchEvent(new Event('scroll'));});
  assert.equal(atHome,true);
  width.matches=false;
  await act(async()=>{width.dispatchEvent(new Event('change'));});
  assert.equal(atHome,false);
});

test('Live speech, interruption, a comparison and Resume use one lesson step and microphone', async t=>{
  const server=await screenServer({
    'lib/studentLiveSession.js':'export const createStudentLive=()=>window.live, inactiveLive={};',
    'lib/lessonPlayback.js':'export const lessonClock=()=>window.clock;',
    'services/studyTutor.js':'export const studyTutor=()=>({dispose(){}});',
    'components/dashboard/LessonTalk.jsx':'export default ()=>null;',
  });
  t.after(()=>server.close());
  const {default:Stage}=await server.ssrLoadModule('/src/components/dashboard/ExploreStage.jsx');
  const {StudentLiveProvider}=await server.ssrLoadModule('/src/components/student/StudentLive.jsx');
  const root=screenRoot(t);
  const captures=[], readings=[], moves=[];
  globalThis.document=window.document=Object.assign(new EventTarget(),{hidden:false});
  t.after(()=>{delete globalThis.document;});
  window.matchMedia=()=>({matches:false});
  let now=0;
  window.clock=lessonClock(()=>now);
  const live=window.live=createStudentLive({
    environment:window,
    connect:({events})=>{captures.push(events);return {discard(){}};},
    play(config) {
      readings.push(config);
      config.onState('loading');
      return ()=>{config.stopped=true;};
    },
  });
  const content=lessonContent('plates','en'), frames=lessonFrames('plates',content,'en');
  let stage;
  // Render the real player hooks and retain their controls without mounting
  // a DOM, canvas, speech recognizer or any network-backed model.
  function Probe() {
    stage=Stage({model:'plates',content,frames,locale:'en',lessonScope:{nodeId:'example'},
      state:{frame:'2'},step:2,onState:changes=>moves.push(changes)});
    return null;
  }
  const canvas=()=>findElement(stage,node=>node.props?.clock)?.props;
  const control=name=>findElement(stage,node=>node.props?.name===name)?.props;
  function onTurn(text,{surface,signal}) {
    const plan={action:'compare',target:2,reply:'Look at the wider gap.'};
    return surface.onPlan(plan,{signal,text});
  }
  await act(async()=>root.render(h(StudentLiveProvider,{locale:'en',onTurn},h(Probe))));
  await act(async()=>live.start());
  await act(async()=>captures[0].ready());
  assert.equal(readings.length,1);
  assert.equal(canvas().playing,false,'wait for the actual playback event');
  await act(async()=>readings[0].onState('speaking'));
  assert.equal(canvas().playing,true);
  assert.ok(control('Pause'));
  now+=3000;
  await act(async()=>captures[0].speech());
  assert.equal(readings[0].stopped,true);
  assert.equal(canvas().playing,false);
  now+=1700;
  assert.equal(window.clock.elapsed(),3000);
  await act(async()=>captures[0].final('Compare a different gap'));
  await act(async()=>readings[1].onState('speaking'));
  assert.equal(canvas().setting,2);
  assert.equal(canvas().temporary,true);
  assert.equal(window.clock.elapsed(),0);
  now+=800;
  await act(async()=>control('Pause').onClick());
  await act(async()=>control('Resume step 3').onClick());
  assert.equal(readings[2].cue,readings[0].cue);
  assert.equal(readings[1].cue,undefined,'a freeform answer never changes the lesson cue');
  assert.equal(canvas().temporary,false);
  assert.equal(canvas().setting,frames[2].setting);
  assert.equal(window.clock.elapsed(),3000);
  await act(async()=>readings[2].onState('speaking'));
  now+=400;
  assert.equal(window.clock.elapsed(),3400);
  await act(async()=>live.pause());
  assert.equal(canvas().playing,false);
  await act(async()=>live.typeInstead());
  assert.equal(live.snapshot().phase,'paused','a deliberate pause stays private');
  assert.equal(captures.length,1);
  for(const focus of ['.lesson-caption','.sl-panel']) {
    stage.props.onKeyDown({key:'ArrowRight',target:{closest:selector=>selector.includes(focus)},
      preventDefault:()=>assert.fail('the lesson must leave the focused control in charge')});
  }
  assert.deepEqual(moves,[]);
  await act(async()=>live.end());
  await act(async()=>live.start());
  await act(async()=>captures[1].fail('missing'));
  await act(async()=>live.typeInstead());
  assert.equal(live.snapshot().phase,'muted');
  assert.equal(live.snapshot().textOnly,true);
  assert.equal(live.snapshot().notice,'');
  assert.equal(live.snapshot().mic,'off');
  assert.equal(live.snapshot().transcript.length,0);
  assert.equal(captures.length,2,'typing never reopens a failed microphone');
  await act(async()=>live.end());
});

test('a review returns to the same practice topic with the currently selected step and language',async t=>{
  const server=await screenServer({
    'components/dashboard/ExploreStage.jsx':'export default props=>{window.stage=props;return null;};',
    'components/dashboard/LessonCanvas.jsx':'export default ()=>null;',
    'hooks/useCurriculumProgress.js':'export const useCurriculumOutline=()=>({});',
    'hooks/useExploreChecks.js':'export const useExploreChecks=()=>({summary:{attempts:[]}});',
  });
  t.after(()=>server.close());
  const {default:Study}=await server.ssrLoadModule('/src/components/dashboard/StudyExample.jsx');
  const root=screenRoot(t);
  const node={id:'sample:topic:motion',kind:'topic',title:'Motion'};
  const path='/?explore=1&frame=1&teach=hi&lab=trolley&review=practice';
  await act(async()=>root.render(h(MemoryRouter,{initialEntries:[path]},h(Study,{
    model:'trolley',locale:'en',accountId:'a',workspaceId:'p',
    outline:{node,trail:[{id:'subject',title:'Physics'},node],children:[]},
  }))));
  await act(async()=>window.stage.onState({frame:'2'}));
  const link=new URL(window.stage.returnToPractice.props.to,'http://student.localhost:5197');
  assert.equal(link.pathname,'/dashboard/practice');
  assert.deepEqual(Object.fromEntries(link.searchParams),{
    curriculum:node.id,explore:'1',frame:'2',teach:'hi',lab:'trolley',setting:'1',
  });
});

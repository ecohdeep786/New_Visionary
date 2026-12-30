import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exampleModels, exampleFor, exampleSettings, subjectExample } from '../src/lib/chapterExamples.js';
import { lessonContent, lessonCopy, lessonFrames, lessonGuidance, lessonPosition, lessonQuestions, lessonRoute } from '../src/lib/visualLesson.js';
import { drawLesson, initialCamera } from '../src/lib/lessonModels.js';
import { placeLessonPins, projection } from '../src/lib/lessonProjection.js';
import { exampleParams, examplePath, studyDestination, resolvedCurriculum } from '../src/lib/curriculumLinks.js';
import { holdQuestion, takeQuestion, questionDictation, readLessonHelp } from '../src/lib/lessonQuestion.js';

test('KAN-71 guided questions only use the displayed lesson, adjacent steps and an unsolved prediction', () => {
  for (const lang of ['en', 'hi', 'bn']) {
    for (const model of exampleModels) {
      const content = lessonContent(model, lang);
      const frames = lessonFrames(model, content, lang);
      for (const frame of frames) {
        const options = lessonQuestions(content, frames, frame);
        assert.equal(options.length, 4);
        for (const { prompt, lines } of options) {
          if (lang !== 'en') assert.notEqual(lessonCopy(lang)(prompt), prompt);
          assert.ok(lines.every(line => typeof line === 'string' && line.trim()), model);
        }
        assert.deepEqual(options[0].lines, [lessonGuidance(frames, frame)]);
        assert.deepEqual(options[1].lines, [content.note]);
        const start = Math.max(frame.setting, 1);
        assert.deepEqual(options[2].lines, [frames[start].text, frames[start + 1].text]);
        assert.deepEqual(options[3].lines, [content.question, content.hint]);
      }
    }
  }
});

test('KAN-71 explicit read aloud cancels once and ignores callbacks after a change of question', () => {
  const results = [];
  const requests = [];
  let cancels = 0;
  const speech = {
    getVoices: () => ['hi-IN','bn-IN'].map(lang => ({ lang, localService: true })),
    speak: message => requests.push(message),
    cancel() { cancels++; requests.at(-1).onerror(); },
  };
  const settings = { speech, Utterance: class { constructor(text) { this.text = text; } },
    lines: ['First step.', 'Second step.'], locale: 'hi', finish: success => results.push(success) };
  const stop = readLessonHelp(settings);
  assert.equal(requests[0].lang, 'hi-IN');
  assert.equal(requests[0].text, 'First step. Second step.');
  stop();
  stop();
  requests[0].onend();
  assert.deepEqual(results, []);
  const done = readLessonHelp({ ...settings, locale: 'bn' });
  assert.equal(requests[1].lang, 'bn-IN');
  requests[1].onend();
  requests[1].onerror();
  done();
  assert.deepEqual(results, [true]);
  for (const unavailable of [null, { speaking: true }, { pending: true }, { speak() { throw Error(); } }]) {
    readLessonHelp({ ...settings, speech: unavailable })();
  }
  assert.equal(cancels, 1);
  assert.deepEqual(results, [true, false, false, false, false]);
});

test('question support comes from the selected lesson and reading, with a clearly labelled draft', () => {
  for (const locale of ['en','hi','bn']) {
    for (const label of ['From this lesson','Draft a question','Open question draft'])
      if (locale !== 'en') assert.notEqual(lessonCopy(locale)(label), label);
    for (const model of [...exampleModels,'reading']) {
      const content=lessonContent(model,locale,'The water cycle','geography');
      const frames=lessonFrames(model,content,locale);
      for (const frame of frames) {
        const guidance=lessonGuidance(frames,frame);
        assert.ok(guidance);
        assert.equal(guidance,frames[frame.setting+1].text);
      }
    }
  }
});

test('each visual step and each locale round-trip through Learn, Build and Ask without an answer',()=>{
  for(const model of [...exampleModels,'reading']) for(const locale of ['en','hi','bn']) {
    const content=lessonContent(model,locale,'The water cycle','geography');
    const frames=lessonFrames(model,content,locale);
    assert.equal(frames[0].setting,exampleSettings(model));
    assert.equal(frames.length,content.settings.length+2);
    for(const [i,frame] of frames.entries()) {
      assert.ok(frame.text && frame.name && content.results[frame.setting]);
      if(i && i<frames.length-1) assert.equal(frame.setting,i-1);
      for(const section of ['ask','build','learn']) {
        const options={frame:String(i),setting:String(frame.setting),teach:locale,transcript:'1',check:'1'};
        const link=examplePath(section,'test:chapter:1',{...options,answer:'a',message:'private'});
        const params=new URL(link,'http://localhost').searchParams;
        assert.equal(params.has('answer') || params.has('message'),false);
        assert.deepEqual(exampleParams(params),{...options,explore:'1'});
        assert.equal(lessonPosition(frames,exampleParams(params)),i);
      }
    }
    assert.equal(lessonPosition(frames,{setting:'0'}),1);
    assert.equal(lessonPosition(frames,{frame:'9'}),0);
  }
  assert.deepEqual(exampleParams(new URLSearchParams('explore=1&frame=-2&setting=7&transcript=maybe')),{explore:'1'});
  assert.equal(exampleFor('Frog anatomy','biology'),'frog');
  assert.equal(exampleFor('Frog anatomy','history'),null);
  assert.equal(exampleFor('Matter in our surroundings','chemistry'),'matter');
});

test('topic aliases keep subject boundaries and source-only readings use the supplied outline',()=>{
  assert.equal(exampleFor('Motion in a magnetic field','physics'),'tracks');
  assert.equal(exampleFor('AND gate','physics'),'gate');
  assert.equal(exampleFor('Functions','mathematics'),'map');
  assert.equal(exampleFor('Functions','literature'),null);
  assert.equal(exampleFor('Reflection of light and colour','physics'),null);
  const guide=lessonContent('reading','en','Water','geography',{
    node:{sourceSection:'Page 8'},children:[{title:'Tides'}],prerequisites:[{title:'Gravity'}]});
  assert.match(guide.note,/Water · Page 8/);
  assert.match(guide.results[0],/Gravity/);
  assert.match(guide.results[1],/Tides/);
  assert.equal(guide.correct,undefined);
});

test('supplemental visuals require a matching authorized subject and cannot become curriculum attachments',()=>{
  const node={kind:'subject',id:'test:subject:biology',title:'Biology'};
  const data={status:'ready',node,trail:[node],source:{medium:'en'}};
  assert.equal(subjectExample(data,node.id).model,'frog');
  assert.equal(resolvedCurriculum(data,node.id),null);
  assert.equal(subjectExample(data,'test:subject:chemistry'),null);
  assert.equal(subjectExample({...data,status:'denied'},node.id),null);
  assert.equal(subjectExample({...data,trail:[]},node.id),null);
  assert.equal(subjectExample({...data,node:{...node,title:'English'}},node.id),null);
  const source=new URL(examplePath('learn',node.id,{frame:'2'}),'http://localhost');
  for(const key of ['ask','build']) assert.equal(studyDestination({key},source),examplePath(key,node.id,{frame:'2'}));
});

test('the sidebar round trip keeps a topic and its frame, never a draft or an ambiguous id',()=>{
  const node='test:topic:1', state={setting:'1',frame:'2',transcript:'1'};
  const build={key:'build',to:'/dashboard/build'}, learn={key:'learn',to:'/dashboard/learn'};
  const source=new URL(examplePath('learn',node,state),'http://localhost');
  source.searchParams.set('text','private');
  assert.equal(studyDestination(build,source),examplePath('build',node,state));
  for(const section of ['ask','build']){
    const page=new URL(examplePath(section,node,state),source);
    assert.equal(studyDestination(learn,page),examplePath('learn',node,state));
    page.searchParams.append('curriculum','other');
    assert.equal(studyDestination(learn,page),learn.to);
  }
  source.searchParams.append('node','other');
  assert.equal(studyDestination(build,source),build.to);
});

test('navigates children, siblings and chapter boundaries only in the same verified outline',()=>{
  const rows=['subject','book','chapter','topic','concept'].map((kind,i)=>({id:'row-'+i,kind}));
  const branch=(n,children=[])=>({uid:'owner',workspaceId:'personal',status:'ready',
    release:{id:'edition',medium:'en',manifestDigest:'A'},node:rows[n],children,trail:rows.slice(0,n+1)});
  const next={id:'new',kind:'chapter'};
  const book=branch(1,[{id:'previous',kind:'chapter'},rows[2],next]);
  const chapter=branch(2,[rows[3]]);
  const topic=branch(3,[rows[4]]);
  assert.equal(lessonRoute(chapter,[book]).next,rows[3]);
  assert.equal(lessonRoute(topic,[chapter,book]).next,rows[4]);
  assert.deepEqual(lessonRoute(branch(4),[topic,chapter,book]),{next,number:2});
  assert.equal(lessonRoute(branch(3),[chapter,book]).next,next);
  assert.equal(lessonRoute(branch(2),[book]).next,next);
  const second={kind:'topic',id:'sibling'};
  assert.equal(lessonRoute(branch(3),[branch(2,[rows[3],second]),book]).next,second);
  assert.equal(lessonRoute(branch(3),[book]).next,undefined);
  for(const change of [{uid:'other'},{workspaceId:'school'},{status:'blocked'},{children:[next]},
    {release:{...book.release,manifestDigest:'B'}},{release:{...book.release,medium:'hi'}},
    {release:{...book.release,id:'retired'}},{trail:[{id:'other'},rows[1]]}]) {
    assert.equal(lessonRoute(branch(2),[{...book,...change}]).next,undefined);
  }
});

test('a question is a single-use in-memory transfer scoped to the exact account, workspace and topic',()=>{
  const key=holdQuestion('a','p','node','What happens?',true);
  for(const args of [['different','a','p','node'],[key,'x','p','node'],[key,'a','org','node'],[key,'a','p','node2']])
    assert.equal(takeQuestion(...args),null);
  assert.deepEqual(takeQuestion(key,'a','p','node'),{text:'What happens?',attach:true});
  assert.equal(takeQuestion(key,'a','p','node'),null);
});

test('switching dictation language preserves text, unlocks submission and ignores stale speech',()=>{
  let listening, failed, text='Typed question', active;
  class Recognition {
    processLocally=false;
    start(){ active=this; }
    abort(){ this.aborted=true; this.onend(); }
    stop(){ this.onend(); }
    result(words,isFinal=true){ this.onresult({results:[{isFinal,0:{transcript:words}}]}); }
  }
  const callbacks={Recognition,listen:v=>{listening=v;},fail:v=>{failed=v;},change:f=>{text=f(text);}};
  const first=questionDictation({...callbacks,locale:'en'});
  first.toggle();
  const old=active;
  assert.equal(listening,true);
  first.cancel();
  const second=questionDictation({...callbacks,locale:'hi'});
  assert.equal(old.aborted,true);
  assert.equal(listening,false);
  second.toggle();
  assert.equal(active.lang,'hi-IN');
  assert.equal(active.processLocally,true);
  old.result('stale');old.onerror();old.onend();
  assert.equal(listening,true);
  assert.equal(failed,false);
  assert.equal(text,'Typed question');
  active.result('अधूरा',false);
  assert.equal(text,'Typed question');
  active.result('नमस्ते');
  active.result('duplicate');
  assert.equal(listening,false);
  assert.equal(text,'Typed question नमस्ते');
  const blocked=questionDictation({...callbacks,locale:'bn',Recognition:class extends Recognition {
    start(){ throw new Error('permission denied'); }
  }});
  blocked.toggle();
  assert.equal(listening,false);
  assert.equal(failed,true);
  assert.equal(text,'Typed question नमस्ते');
});

function draftVoice(text = 'Typed question') {
  const sessions = [], timers = new Map();
  const environment = {
    document: { hidden: false },
    SpeechRecognition: class {
      processLocally = false;
      start() { sessions.push(this); }
      abort() { this.aborted = true; this.onend?.(); }
    },
    setTimeout(callback, delay) { timers.set(callback, delay); return callback; },
    clearTimeout(callback) { timers.delete(callback); },
  };
  const draft = { text, environment, sessions, timers };
  draft.control = questionDictation({
    locale: 'en', environment,
    listen: value => { draft.listening = value; },
    fail: value => { draft.failed = value; },
    change: update => { draft.text = update(draft.text); },
  });
  return draft;
}

test('KAN-71 Ask drafts never start a remote recognizer or lose typed text after permission denial', () => {
  for (const kind of ['missing', 'remote', 'denied']) {
    const draft = draftVoice();
    if (kind === 'missing') delete draft.environment.SpeechRecognition;
    if (kind === 'remote') draft.environment.SpeechRecognition = class {
      abort() {}
      start() { draft.sessions.push(this); }
    };
    draft.control.toggle();
    if (kind === 'denied') draft.sessions[0].onerror({ error: 'not-allowed' });
    assert.equal(draft.sessions.length, kind === 'denied' ? 1 : 0);
    assert.equal(draft.failed, true);
    assert.equal(draft.listening, false);
    assert.equal(draft.text, 'Typed question');
    assert.equal(draft.timers.size, 0);
  }
});

test('KAN-71 Ask draft timeout and cancellation ignore stale finals and allow another local turn', () => {
  const draft = draftVoice();
  draft.control.toggle();
  const late = draft.sessions[0].onresult;
  const [[expire, delay]] = draft.timers;
  assert.ok(delay > 0 && delay <= 30000);
  expire();
  assert.equal(draft.sessions[0].aborted, true);
  assert.equal(draft.failed, true);
  draft.control.toggle();
  assert.equal(draft.listening, true);
  assert.equal(draft.failed, false);
  late({ results: [{ isFinal: true, 0: { transcript: 'old words' } }] });
  assert.equal(draft.text, 'Typed question');
  draft.control.toggle();
  assert.equal(draft.sessions[1].aborted, true);
  assert.equal(draft.listening, false);
  assert.equal(draft.timers.size, 0);
});

test('KAN-71 Ask never records while hidden, appends late hidden words or exceeds the draft limit', () => {
  const draft = draftVoice('x'.repeat(3496));
  const finish = transcript => draft.sessions.at(-1).onresult({ results: [{ isFinal: true, 0: { transcript } }] });
  draft.environment.document.hidden = true;
  draft.control.toggle();
  assert.equal(draft.sessions.length, 0);
  draft.environment.document.hidden = false;
  draft.control.toggle();
  draft.environment.document.hidden = true;
  finish('hidden words');
  assert.equal(draft.text, 'x'.repeat(3496));
  draft.environment.document.hidden = false;
  draft.control.toggle();
  finish('new words');
  assert.equal(draft.text, 'x'.repeat(3496) + ' new');
  draft.control.toggle();
  draft.control.dispose();
  finish('late words');
  assert.equal(draft.sessions.at(-1).aborted, true);
  assert.equal(draft.timers.size, 0);
});

// Exercise the renderer without a GPU and fail on invalid coordinates, colors
// or invisible scenes. Pixel appearance is checked in the actual product.
test('every 3D model draws its full setting range at multiple angles on a phone and desktop',()=>{
  let calls=0;
  function record(...args) {
    for(const arg of args) {
      if(typeof arg==='number') assert.ok(Number.isFinite(arg));
      if(typeof arg==='string') assert.doesNotMatch(arg,/NaN|undefined/);
    }
    calls++;
  }
  function gradient(...args){record(...args);return {addColorStop:record};}
  const ctx={createLinearGradient:gradient,createRadialGradient:gradient};
  for(const op of ['arc','quadraticCurveTo','fillRect','fill','fillText','stroke','lineTo','beginPath','moveTo','closePath',
    'save','restore','translate','rotate','scale','clearRect','setLineDash']) ctx[op]=record;
  for(const model of [...exampleModels,'reading']) {
    const content=lessonContent(model,'en','Reading','geography');
    const camera=initialCamera(model);
    for(let i=0;i<content.settings.length;i++) {
      for(const angle of [0,1.7,-2.5]) {
        calls=0;
        const width=angle?350:1000, height=angle?260:480;
        const parts=drawLesson(ctx,width,height,model,i,4.8,{...camera,yaw:camera.yaw+angle},angle<0);
        assert.ok(calls>40,model+' at '+angle);
        const labels=parts.map(p=>p.label);
        assert.ok(labels.length>0,model);
        if(model==='reading') assert.deepEqual(labels,['Key idea','Evidence','Connection']);
        assert.equal(new Set(labels).size,labels.length,model);
        if(model==='frog') assert.deepEqual(labels,[['Eye','Moist skin','Webbed foot'],['Forelimb','Spine','Hind limb'],['Heart','Lung']][i]);
        const pins=placeLessonPins(parts,width,height);
        for(const {x,y,left,top,label} of pins) {
          assert.ok([x,y,left,top].every(Number.isFinite),label);
          assert.ok(left>=22 && left<=width-22 && top>=72 && top<=height-22,label);
          for(const locale of ['hi','bn']) assert.notEqual(lessonCopy(locale)(label),label);
        }
        for(const [k,p] of pins.entries()) for(const q of pins.slice(k+1))
          assert.ok(Math.abs(p.left-q.left)>=44 || Math.abs(p.top-q.top)>=44,model+' '+p.label+' & '+q.label);
      }
    }
  }
});

test('corners stay inside a thin rounded face as it turns edge-on',()=>{
  const rect=[[-3,0,-1],[3,0,-1],[3,0,1],[-3,0,1]];
  for(const pitch of [0,.0001,-.002,.01,.75]) {
    const points=[];
    const add=(x,y)=>points.push({x,y});
    const ctx={
      lineTo:add,moveTo:add,quadraticCurveTo(x,y,u,v){add(x,y);add(u,v);},
      clearRect(){},beginPath(){},closePath(){},fill(){},
      createLinearGradient(){return {addColorStop(){}};},
    };
    const scene=projection(ctx,560,340,{yaw:.67,pitch,zoom:1});
    const corners=rect.map(scene.project);
    scene.face(rect,'#874125',{radius:.3});
    scene.paint();
    assert.ok(points.length>=5);
    for(const axis of ['x','y']){
      const bounds=corners.map(p=>p[axis]);
      assert.ok(points.every(p=>p[axis]>=Math.min(...bounds)-1e-6 && p[axis]<=Math.max(...bounds)+1e-6));
    }
  }
});

test('inspection anchors follow the camera and layered points remain selectable',()=>{
  const {mark,parts}=projection({},320,240,initialCamera('frog'));
  const rotated=projection({},320,240,{...initialCamera('frog'),yaw:1.4});
  for(const name of ['A','B','C']) {
    mark(name,[1,0,0]);
    rotated.mark(name,[1,0,0]);
  }
  assert.notEqual(parts[0].x,rotated.parts[0].x);
  const pins=placeLessonPins(parts,320,240);
  assert.equal(new Set(pins.map(p=>p.left+','+p.top)).size,3);
  const [foot]=placeLessonPins([{label:'Foot',x:277,y:120}],288,166);
  assert.ok(foot.left+22<=288-49 || foot.top-22>=137,'compact zoom controls stay clear');
});

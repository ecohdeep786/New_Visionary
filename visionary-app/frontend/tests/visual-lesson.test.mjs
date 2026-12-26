import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exampleModels, exampleFor, exampleSettings, subjectExample } from '../src/lib/chapterExamples.js';
import { lessonContent, lessonFrames, lessonPosition, lessonRoute } from '../src/lib/visualLesson.js';
import { drawLesson, initialCamera } from '../src/lib/lessonModels.js';
import { exampleParams, examplePath, studyDestination, resolvedCurriculum } from '../src/lib/curriculumLinks.js';
import { holdQuestion, takeQuestion } from '../src/lib/lessonQuestion.js';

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
  for(const op of ['arc','arcTo','fillRect','fill','fillText','stroke','lineTo','beginPath','moveTo','closePath',
    'save','restore','translate','rotate','scale','clearRect','setLineDash']) ctx[op]=record;
  for(const model of [...exampleModels,'reading']) {
    const content=lessonContent(model,'en','Reading','geography');
    const camera=initialCamera(model);
    for(let i=0;i<content.settings.length;i++) {
      for(const angle of [0,1.7,-2.5]) {
        calls=0;
        drawLesson(ctx,angle?350:1000,angle?260:480,model,i,4.8,{...camera,yaw:camera.yaw+angle},angle<0);
        assert.ok(calls>40,model+' at '+angle);
      }
    }
  }
});
